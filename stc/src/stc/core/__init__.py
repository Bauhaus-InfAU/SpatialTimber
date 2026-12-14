"""Own code taken over from the research code (rebuild R3, decision H18): the room analysis and checker (`roomcheck`,
`room_rules`, `room_filters`, `room_config`, `room_render`), the Furnisher wrapper (`furnisher_wrapper`), the drawing
keys and canonical forms (`drawing_keys`, `symmetry`), outlines and occupancy (`occupancy`, `grid_common`, `outlines`,
`outline_shapes`), the door wall (`doorwall`), the layout measures (`layout_metrics`) and the shape contexts
(`contexts`, `context_common`).

Each module names the file it was taken from and that file's sha256 in its first docstring line. It holds the closure
of the names the studio and the archive call, copied statement by statement (`apps/studio/tools/takeover/closure.py`,
checked by `verify_copy.py`); only the imports between these modules are rewritten. The bytes of these modules enter
the measure versions (`stc.evals.measures.versioning`): a change is a new version.
"""
