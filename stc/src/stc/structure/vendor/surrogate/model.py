import torch
import torch.nn as nn
import torch.nn.functional as F


class CBAM(nn.Module):
    def __init__(self, channels, reduction=16):
        super().__init__()
        self.channels = channels
        hidden = max(channels // reduction, 1)
        self.mlp = nn.Sequential(
            nn.Conv2d(channels, hidden, kernel_size=1, bias=True),
            nn.ReLU(inplace=True),
            nn.Conv2d(hidden, channels, kernel_size=1, bias=True),
        )
        self.spatial_conv3 = nn.Conv2d(2, 1, kernel_size=3, padding=1, bias=False)
        self.spatial_conv5 = nn.Conv2d(2, 1, kernel_size=5, padding=2, bias=False)
        self.spatial_conv7 = nn.Conv2d(2, 1, kernel_size=7, padding=3, bias=False)
        self.sigmoid = nn.Sigmoid()

    def forward(self, x):
        avg = F.adaptive_avg_pool2d(x, 1)
        maxi = F.adaptive_max_pool2d(x, 1)
        ca = self.mlp(avg) + self.mlp(maxi)
        ca = self.sigmoid(ca)
        x = x * ca

        b, c, h, w = x.shape
        avg_c = torch.mean(x, dim=1, keepdim=True)
        max_c, _ = torch.max(x, dim=1, keepdim=True)
        s = torch.cat([avg_c, max_c], dim=1)
        min_hw = min(h, w)
        if min_hw <= 8:
            s_out = self.spatial_conv3(s)
        elif min_hw <= 20:
            s_out = self.spatial_conv5(s)
        else:
            s_out = self.spatial_conv7(s)
        sa = self.sigmoid(s_out)
        return x * sa


class ResidualBlock(nn.Module):
    def __init__(self, in_c, out_c, stride=1, downsample=None):
        super().__init__()
        self.conv1 = nn.Conv2d(in_c, out_c, 3, stride, 1, bias=False)
        self.bn1 = nn.BatchNorm2d(out_c)
        self.relu = nn.ReLU(inplace=True)
        self.conv2 = nn.Conv2d(out_c, out_c, 3, 1, 1, bias=False)
        self.bn2 = nn.BatchNorm2d(out_c)
        self.downsample = downsample

    def forward(self, x):
        identity = x
        if self.downsample:
            identity = self.downsample(x)
        return self.relu(self.bn2(self.conv2(self.relu(self.bn1(self.conv1(x))))) + identity)


class UpBlock(nn.Module):
    def __init__(self, in_channels, out_channels, skip_channels, use_cbam=False):
        super().__init__()
        self.upsample = nn.Upsample(scale_factor=2, mode='bilinear', align_corners=True)
        self.conv = nn.Sequential(
            nn.Conv2d(in_channels + skip_channels, out_channels, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(out_channels),
            nn.ReLU(inplace=True),
            nn.Conv2d(out_channels, out_channels, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(out_channels),
            nn.ReLU(inplace=True)
        )
        self.use_cbam = use_cbam
        if self.use_cbam:
            self.cbam = CBAM(in_channels + skip_channels)

    def forward(self, x, skip):
        x = self.upsample(x)
        if x.size(2) != skip.size(2) or x.size(3) != skip.size(3):
            x = F.interpolate(x, size=(skip.size(2), skip.size(3)), mode='bilinear', align_corners=True)
        x = torch.cat([x, skip], dim=1)
        if self.use_cbam:
            x = self.cbam(x)
        x = self.conv(x)
        return x


class ResNetUNet(nn.Module):
    """
    U-Net with ResNet encoder and optional CBAM attention for predicting
    per-pixel stress utilization and displacement fields from timber wall geometry.

    Input:  (B, 20, 32, 96)  — 17 geometry + 2 GPS + 1 proximity channel
    Output: (B, 22, 32, 96)  — 16 stress/utilization + 6 displacement channels
    """

    def __init__(self, in_channels=20, out_channels=22, cbam_bridge=True, cbam_decoder=True):
        super(ResNetUNet, self).__init__()

        self.conv1 = nn.Conv2d(in_channels, 64, kernel_size=7, stride=1, padding=3, bias=False)
        self.bn1 = nn.BatchNorm2d(64)
        self.relu = nn.ReLU(inplace=True)
        self.maxpool = nn.MaxPool2d(kernel_size=3, stride=2, padding=1)

        self.layer1 = self._make_layer(64, 64, 2, stride=1)
        self.layer2 = self._make_layer(64, 128, 2, stride=1)
        self.layer3 = self._make_layer(128, 256, 2, stride=2)
        self.layer4 = self._make_layer(256, 512, 2, stride=1)

        self.bridge = nn.Sequential(
            nn.Conv2d(512 + 256, 256, kernel_size=3, padding=1),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True)
        )
        self.use_cbam_bridge = cbam_bridge
        if self.use_cbam_bridge:
            self.bridge_cbam = CBAM(256)

        self.up2 = UpBlock(256, 128, 128, use_cbam=cbam_decoder)
        self.up3 = UpBlock(128, 64, 64, use_cbam=cbam_decoder)
        self.up4 = UpBlock(64, 64, 64, use_cbam=cbam_decoder)

        self.up_final = nn.Sequential(
            nn.Conv2d(64, 64, kernel_size=3, padding=1),
            nn.ReLU(inplace=True),
            nn.Conv2d(64, out_channels, kernel_size=1)
        )

    def _make_layer(self, in_c, out_c, blocks, stride=1):
        ds = None
        if stride != 1 or in_c != out_c:
            ds = nn.Sequential(nn.Conv2d(in_c, out_c, 1, stride, bias=False), nn.BatchNorm2d(out_c))
        layers = [ResidualBlock(in_c, out_c, stride, ds)]
        for _ in range(1, blocks):
            layers.append(ResidualBlock(out_c, out_c))
        return nn.Sequential(*layers)

    def forward(self, x):
        input_orig = x

        x = self.conv1(x)
        x = self.bn1(x)
        x = self.relu(x)
        skip1 = x

        x = self.maxpool(x)

        skip2 = self.layer1(x)
        skip3 = self.layer2(skip2)
        skip4 = self.layer3(skip3)
        x = self.layer4(skip4)

        x = torch.cat([x, skip4], dim=1)
        x = self.bridge(x)
        if self.use_cbam_bridge:
            x = self.bridge_cbam(x)

        x = self.up2(x, skip3)
        x = self.up3(x, skip2)
        x = self.up4(x, skip1)

        out = self.up_final(x)

        # Hard Gating: zero out predictions where there is no material
        mask_stress = input_orig[:, 0:16, :, :]
        indices = [0, 3, 6, 9, 12, 15]
        mask_displacement = input_orig[:, indices, :, :]
        full_mask = torch.cat([mask_stress, mask_displacement], dim=1)
        full_mask = (full_mask > 0.1).float()

        out = out * full_mask

        return out
