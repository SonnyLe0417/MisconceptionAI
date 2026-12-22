import { z } from "zod";

export const libraryPageSize = 20;
export const libraryCoverBytes = 90_000;
export const libraryCoverDimension = 480;
export const libraryCursor = z.strictObject({ updated_at: z.iso.datetime({ offset: true }), id: z.uuid() });
export type LibraryCursor = z.infer<typeof libraryCursor>;
export const libraryEntry = libraryCursor.extend({
  title: z.string().max(80),
  lines: z.array(z.string().max(200)).max(20),
  has_cover: z.boolean(),
});
export type LibraryEntry = z.infer<typeof libraryEntry>;
export const libraryPage = z.object({
  items: z.array(libraryEntry).max(libraryPageSize),
  next: libraryCursor.nullable(),
});
export type LibraryPage = z.infer<typeof libraryPage>;

export const libraryCoverUrl = (id: string) => "/api/learn?libraryCover=" + encodeURIComponent(id);
