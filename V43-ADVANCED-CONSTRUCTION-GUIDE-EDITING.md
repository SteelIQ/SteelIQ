# v43 — Advanced Construction Guide Editing

## Select a guide

Use the normal **Select** command and click a placed construction guide in the 3D viewport. A selected guide is highlighted in cyan-blue. The Guide editor shows the selected guide's current name and offset.

## Edit its offset

Enter a signed value in **Offset (mm)** and choose **Apply offset**. Positive and negative values are supported, and decimal millimetre values are preserved. The guide is moved perpendicular to its source edge; its direction and reference edge remain unchanged.

## Reference behavior

- **Free / fixed** — the guide retains its current global position.
- **Follow source element** — the guide stays attached to the same fractional point on the same physical edge of its source element. The displayed guide position is recalculated from the source element's current geometry.

## Locking

**Lock** prevents offset and reference-mode edits. **Unlock** restores those operations. A locked guide may still be duplicated or deleted.

## Parallel copies

Set **Copy spacing (mm)** and **Copies** (1–20), then choose **Duplicate parallel**. Copies are placed at cumulative offsets from the selected guide, retain the source edge and direction, and are created unlocked for independent editing.

## Delete

Use **Delete** in the Guide editor or select a guide in Select mode and press **Delete**. **Clear guides** continues to remove every construction guide.

All guide changes use the metadata-only project update path and do not mark structural analysis results stale.
