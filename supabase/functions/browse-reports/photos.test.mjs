import assert from "node:assert/strict";
import test from "node:test";
import { loadListingPhotos } from "./photos.ts";

const owner = "00000000-0000-0000-0000-000000000001";
const row = (id, type, ...photos) => ({
  owner_id: owner,
  report_id: id,
  public_id: `cloud-${owner}-${id}`,
  report_payload: { type, photos: photos.map(storagePath => ({ storagePath })) },
});
const missing = owner + "/a/photo-0.img";
const good = owner + "/a/photo-1.img";
const other = owner + "/b/photo-0.img";
const lost = row("a", "lost", missing, good);
const found = row("b", "found", other);

test("one missing photo preserves other photos, other reports and the first usable cover", async () => {
  const bucket = {
    async createSignedUrls(paths) {
      assert.deepEqual(paths, [missing, good, other]);
      return { data: [
        { path: null, error: "Object not found", signedUrl: null },
        { path: other, signedUrl: "second" },
        { path: good, signedUrl: "first" },
      ] };
    },
    async createSignedUrl(path) {
      if (path === other) throw new Error("No transformations");
      return { data: { signedUrl: path === good ? "cover" : "wrong" } };
    },
  };
  const result = await loadListingPhotos(bucket, [lost, found]);
  assert.deepEqual(result.get(lost.public_id), [
    { label: "Lost item photo", remoteUrl: "first", thumbnailUrl: "cover" },
  ]);
  assert.deepEqual(result.get(found.public_id), [
    { label: "Found item photo", remoteUrl: "second" },
  ]);
});

test("unavailable storage leaves a text listing for every report", async () => {
  for (const createSignedUrls of [
    async () => ({ error: "offline", data: null }),
    async () => { throw new Error("offline"); },
    async () => ({ data: [{ path: missing, error: "missing", signedUrl: "ignore" }] }),
  ]) {
    const result = await loadListingPhotos({ createSignedUrls }, [lost, found]);
    assert.deepEqual([...result.keys()].sort(), [lost.public_id, found.public_id]);
    assert.deepEqual([...result.values()], [[], []]);
  }
});

test("invalid paths and references outside the report folder are never signed", async () => {
  let calls = 0;
  const invalid = row("a", "lost", other, null, "../secret", good.replace(owner, owner.replace("1", "2")));
  invalid.report_payload.photos.push(null);
  const result = await loadListingPhotos({
    async createSignedUrls() { calls++; },
  }, [invalid]);
  assert.equal(calls, 0);
  assert.deepEqual(result.get(invalid.public_id), []);
});
