// The person's own files, as far as this editor may reach them (F8): none on
// the development page (no dashboard), no choosing for whoever may not write
// (read, frozen) — saving a file one sees is open to everybody who sees it.

import { createContext, useContext } from 'react';
import type { DashboardFiles } from './dashboardBridge.js';

export interface FilesLink {
  /** Choose a file there (D4); missing where the editor may not write. */
  readonly chooseFile?: DashboardFiles['chooseFile'];
  /** Save bytes there (D5). */
  readonly saveFile: DashboardFiles['saveFile'];
}

export const DashboardFilesContext = createContext<FilesLink | null>(null);

export const useDashboardFiles = (): FilesLink | null => useContext(DashboardFilesContext);
