/**
 * Designs on the system clipboard, so they paste into PrintSheet in any browser.
 *
 * A copy is the `.printsheet` project format (`project-file.ts`) holding only the copied
 * designs, with their images, edit originals and vector sources, base64-encoded after a marker
 * line:
 *
 *   PrintSheet designs (2). Paste them into PrintSheet.
 *   PSHEET-CLIP1:<base64>
 *
 * Plain text, because it is the one clipboard type no browser rewrites: Safari strips hidden
 * HTML when a paste crosses to another browser, and Chromium sanitises HTML it reads. Opening
 * goes through `parseProject`, so a pasted copy passes every check an opened file does, and
 * `withContentIds`, so its image ids match their content.
 */
import type { ImageAsset, Sheet } from '@/model/types';
import { withContentIds } from '@/store/content-ids';
import { parseProject, ProjectFileError, serializeProject } from '@/store/project-file';

export const CLIP_MARKER = 'PSHEET-CLIP1:';
/** The largest copy, in project bytes: the clipboard holds it as text a third larger. */
export const MAX_CLIP_BYTES = 64 * 1024 * 1024;
/** How far into the text the marker may start (after the one heading line). */
const MARKER_WITHIN = 200;
/** A multiple of 3, so each chunk encodes to base64 without padding in the middle. */
const ENCODE_CHUNK = 3 * 8192;

type Base64Bytes = Uint8Array & { toBase64?: () => string };
type Base64Static = typeof Uint8Array & { fromBase64?: (text: string) => Uint8Array };

function toBase64(bytes: Uint8Array): string {
  const native = (bytes as Base64Bytes).toBase64;
  if (native) return native.call(bytes);
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += ENCODE_CHUNK) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(at, at + ENCODE_CHUNK))));
  }
  return parts.join('');
}

function fromBase64(text: string): Uint8Array {
  const native = (Uint8Array as Base64Static).fromBase64;
  if (native) return native(text);
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * The clipboard text for the designs `ids` (in sheet order), or `tooLarge` when their project
 * bytes pass `limit`. Throws when a design's image is missing (as Save does).
 */
export async function encodeDesigns(
  sheet: Sheet,
  assets: ReadonlyMap<string, ImageAsset>,
  ids: readonly string[],
  limit = MAX_CLIP_BYTES,
): Promise<{ text: string; count: number } | { tooLarge: true }> {
  const wanted = new Set(ids);
  const designs = sheet.designs.filter((d) => wanted.has(d.id));
  const file = await serializeProject({ ...sheet, designs }, assets);
  if (file.size > limit) return { tooLarge: true };
  const body = toBase64(new Uint8Array(await file.arrayBuffer()));
  const heading = `PrintSheet design${designs.length === 1 ? '' : 's'} (${designs.length}). Paste ${designs.length === 1 ? 'it' : 'them'} into PrintSheet.`;
  return { text: `${heading}\n${CLIP_MARKER}${body}`, count: designs.length };
}

/** Whether clipboard text is a PrintSheet copy (cheap: only looks near the start). */
export function isDesignClip(text: string): boolean {
  const at = text.slice(0, MARKER_WITHIN).indexOf(CLIP_MARKER);
  return at === 0 || (at > 0 && text[at - 1] === '\n');
}

/**
 * Opens a PrintSheet copy. Throws `ProjectFileError` (a message for the user) when the text is
 * damaged or comes from a newer PrintSheet.
 */
export async function decodeDesigns(text: string): ReturnType<typeof parseProject> {
  const start = text.indexOf(CLIP_MARKER);
  if (start < 0 || !isDesignClip(text)) throw damagedClip();
  let bytes: Uint8Array;
  try {
    // Line breaks a clipboard or a mail app added (CRLF on Windows) are not part of the body.
    bytes = fromBase64(text.slice(start + CLIP_MARKER.length).replace(/\s+/g, ''));
  } catch {
    throw damagedClip();
  }
  let opened: Awaited<ReturnType<typeof parseProject>>;
  try {
    opened = await parseProject(new Blob([bytes as BlobPart]));
  } catch (error) {
    if (error instanceof ProjectFileError && /newer version/.test(error.message)) {
      throw new ProjectFileError(
        'These designs were copied from a newer PrintSheet. Reload the page to update.',
      );
    }
    throw error instanceof ProjectFileError ? damagedClip() : error;
  }
  // The ids in a copy are not trusted: each is worked out again from its image.
  return { ...opened, ...(await withContentIds(opened.sheet, opened.assets)) };
}

const damagedClip = (): ProjectFileError =>
  new ProjectFileError('The copied designs are damaged. Copy them again.');
