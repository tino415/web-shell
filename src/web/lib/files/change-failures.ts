export interface Failure {
  heading: string;
  why: string;
}

export const shellSaysWhy = "The shell says why.";
const listIsFresh = "Files shows what is there now.";

export const lineNotTaken: Failure = {
  heading: "The shell did not take the line.",
  why: listIsFresh,
};

export const shellWasLeft: Failure = {
  heading: "The shell was left before this ended.",
  why: listIsFresh,
};

export const couldNotBeRead: Failure = {
  heading: "What is there now could not be read.",
  why: "Open the folder again.",
};

export function isBeingSaved(name: string): Failure {
  return {
    heading: `“${name}” is being saved.`,
    why: "Answer it in the editor, or try again.",
  };
}

export function wasNotMade(name: string): Failure {
  return { heading: `“${name}” was not made.`, why: shellSaysWhy };
}

export function wasNotRenamed(name: string): Failure {
  return { heading: `${name} keeps its name.`, why: shellSaysWhy };
}

export function wasTakenMeanwhile(name: string): Failure {
  return { heading: `“${name}” is already here.`, why: "Nothing was renamed." };
}

export function isGone(name: string): Failure {
  return { heading: `${name} is no longer here.`, why: listIsFresh };
}

export function folderIsStillHere(name: string): Failure {
  return {
    heading: `${name} is still here.`,
    why: "The delete did not finish. Some of what was in it may be gone.",
  };
}

export function isStillHere(name: string): Failure {
  return { heading: `${name} is still here.`, why: shellSaysWhy };
}
