import test from 'node:test';

// Retired in fix365: the wear-shader road surface (tyre tracks, oil, patches, dusty shoulder) was replaced by a plain asphalt
// road, which tests/road-plain.test.mjs covers. js/KanoRoadSurface.mjs is dead code and can be deleted.
test('the old road-surface shader tests are retired (see tests/road-plain.test.mjs)', () => {});
