import { useEffect, useState } from "react";
import { getTrxLayout, onTrxLayout, type TrxLayout } from "../i18n";

/** Schermindeling van het TRX-venster volgen (Instellingen → Weergave). */
export function useLayout(): TrxLayout {
  const [l, setL] = useState<TrxLayout>(getTrxLayout);
  useEffect(() => onTrxLayout(setL), []);
  return l;
}
