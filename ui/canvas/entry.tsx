import * as UI from "../src/index";
import { SampleFloor, PlanGallery } from "../gallery/plan";
import { FrameDemo } from "../gallery/frame";
(window as any).St = { ...UI, Sample: { Floor: SampleFloor, Plan: PlanGallery, Frame: FrameDemo } };
