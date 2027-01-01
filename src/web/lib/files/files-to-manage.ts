export type FilesToManage = ThisFolder | WhatIsThere;

export interface ThisFolder {
  show: "thisFolder";
  targetId: string;
  path: string;
  showsHidden?: boolean;
  marked?: string;
}

export interface WhatIsThere {
  show: "whatIsThere";
  targetId: string;
  folderWhenThereIsNone: string;
}
