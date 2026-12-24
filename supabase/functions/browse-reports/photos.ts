import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

type PhotoBucket = ReturnType<SupabaseClient["storage"]["from"]>;
type Listing = {
  owner_id: string;
  report_id: string;
  public_id: string;
  report_payload: { type?: string; photos?: unknown };
};
type ListingPhoto = { label: string; remoteUrl: string; thumbnailUrl?: string };

function listingPaths(row: Listing): string[] {
  const photos = row.report_payload?.photos;
  if (!Array.isArray(photos)) return [];
  const prefix = `${row.owner_id}/${row.report_id}/`;
  return photos.flatMap((photo) => {
    const path = photo?.storagePath;
    return typeof path === "string" && path.startsWith(prefix) &&
        /^[0-9a-f-]{36}\/[A-Za-z0-9_-]+\/photo-[0-3]\.img$/i.test(path)
      ? [path]
      : [];
  });
}

// Photo availability must never decide whether a report appears in Browse.
export async function loadListingPhotos(bucket: PhotoBucket, rows: Listing[]) {
  const paths = rows.map(listingPaths);
  const uniquePaths = [...new Set(paths.flat())];
  const urls = new Map<string, string>();
  if (uniquePaths.length) {
    try {
      const { data, error } = await bucket.createSignedUrls(uniquePaths, 3600);
      if (!error) {
        for (const photo of data ?? []) {
          if (!photo?.error && photo?.path && photo.signedUrl) {
            urls.set(photo.path, photo.signedUrl);
          }
        }
      }
    } catch {
      // Storage may be unavailable even when the listings query succeeded.
    }
    if (urls.size < uniquePaths.length) {
      console.warn("Unavailable report photos:", uniquePaths.length - urls.size);
    }
  }

  const result = new Map<string, ListingPhoto[]>();
  await Promise.all(rows.map(async (row, index) => {
    const photos: ListingPhoto[] = [];
    let firstPath: string | undefined;
    for (const path of paths[index]) {
      const remoteUrl = urls.get(path);
      if (!remoteUrl) continue;
      firstPath ??= path;
      photos.push({
        label: row.report_payload.type === "lost" ? "Lost item photo" : "Found item photo",
        remoteUrl,
      });
    }
    result.set(row.public_id, photos);
    if (!firstPath) return;
    try {
      const { data, error } = await bucket.createSignedUrl(firstPath, 3600, {
        transform: { width: 720, height: 720, resize: "contain", quality: 70 },
      });
      if (!error && data?.signedUrl) photos[0].thumbnailUrl = data.signedUrl;
    } catch {
      // Keep the full-size URL when the optional thumbnail is unavailable.
    }
  }));
  return result;
}
