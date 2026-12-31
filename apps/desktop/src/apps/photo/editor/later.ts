// What PhotoView is given, and what one part of it needs from a part that comes after.
import type { DragEvent } from 'react';
import type { PhotosState } from '../usePhotos';

export interface PhotoViewGiven {
  photos: PhotosState;
  canEmail: boolean;
  review: { conversation: string } | null | undefined;
  working: boolean;
  onDrop: (e: DragEvent) => void;
  onEditInPaint: ((pixels: HTMLCanvasElement, source: string | undefined, name: string) => Promise<unknown> | void) | undefined;
}

/** Filled once every part has run, so it is only read by what happens after: a press, a key, an effect. */
export interface Later {

}
