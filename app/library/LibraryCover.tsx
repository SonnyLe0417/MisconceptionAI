"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { libraryCoverUrl, type LibraryEntry } from "../../lib/library";
import { useLanguage } from "../locale";

export function LibraryCover({ item, detail = false, revision = 0 }: {
  item: LibraryEntry; detail?: boolean; revision?: number;
}) {
  const { l } = useLanguage();
  const [broken, setBroken] = useState(false);
  if (item.has_cover && !broken) {
    // Private images use the signed-in client's cookie without going through an image cache.
    return <div className={detail ? "library-detail-cover" : "library-cover"}>
      <img src={libraryCoverUrl(item.id) + (revision ? `&v=${revision}` : "")}
        alt={detail ? l("Worksheet cover", "Portada de la hoja") : ""}
        loading={detail ? "eager" : "lazy"} decoding="async" onError={() => setBroken(true)} />
    </div>;
  }
  if (detail) return null;
  return <div className="library-cover library-cover-fallback" aria-hidden="true">
    <FileText />
    {item.lines.slice(0, 3).map((line, index) => <span key={index}>{line}</span>)}
  </div>;
}
