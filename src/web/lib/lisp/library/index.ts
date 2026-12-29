import { functionBuiltins } from "./functions";
import type { Builtin, LibraryHost } from "./host";
import { listBuiltins } from "./lists";
import { logicBuiltins } from "./logic";
import { numberBuiltins } from "./numbers";
import { stringBuiltins } from "./strings";

export function coreLibrary(host: LibraryHost): Builtin[] {
  return [
    ...numberBuiltins,
    ...logicBuiltins(host),
    ...listBuiltins(host),
    ...stringBuiltins,
    ...functionBuiltins(host),
  ];
}
