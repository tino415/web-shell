import { describe, expect, it } from "vitest";
import { formatForm } from "./format";

const TEST_HERE = `(defcommand test-here ()
  "Save, then run the tests of this file's project."
  :label "Test"
  (save-buffer)
  (let ((root (project-root (buffer-file))))
    (terminal-run (concat "cd " root " && pnpm test"))))`;

describe("formatForm", () => {
  it("lays out a defcommand with a let", () => {
    const squashed = TEST_HERE.replace(/\s+/g, " ");
    expect(formatForm(squashed)).toBe(TEST_HERE);
  });

  it("indents the bodies of let and when by two and aligns other arguments", () => {
    const source =
      '(defcommand rename-current-file (new-name) "Rename the file of this buffer." :label "Rename" :category "Files" (let ((old (buffer-file)) (directory (file-name-directory (buffer-file-name-of-this-buffer)))) (when (file-exists-p old) (rename-file old (concat directory new-name)) (message "Renamed %s to %s" old new-name))))';
    expect(formatForm(source)).toBe(`(defcommand rename-current-file (new-name)
  "Rename the file of this buffer."
  :label "Rename"
  :category "Files"
  (let ((old (buffer-file))
        (directory (file-name-directory (buffer-file-name-of-this-buffer))))
    (when (file-exists-p old)
      (rename-file old (concat directory new-name))
      (message "Renamed %s to %s" old new-name))))`);
  });

  it("keeps a short form on one line", () => {
    expect(formatForm("(when  ready\n   (go))")).toBe("(when ready (go))");
    expect(formatForm("(defun f (x) (* x 2))")).toBe("(defun f (x) (* x 2))");
  });

  it("aligns the arguments of an ordinary call under the first", () => {
    const source =
      '(some-function "a first argument that is long" "a second argument that is long" (nested call))';
    expect(formatForm(source)).toBe(`(some-function "a first argument that is long"
               "a second argument that is long"
               (nested call))`);
  });

  it("indents condition-case and unwind-protect as Emacs does", () => {
    const source =
      '(condition-case err (delete-the-file-at-this-path "/some/rather/long/path/to/a/file.txt") (error (message "Could not: %s" (error-message-string err))))';
    expect(formatForm(source)).toBe(`(condition-case err
    (delete-the-file-at-this-path "/some/rather/long/path/to/a/file.txt")
  (error (message "Could not: %s" (error-message-string err))))`);
  });

  it("starts lines after the first at the indent column", () => {
    const source =
      '(when (buffer-modified-p) (save-buffer) (message "Saved the buffer before running the tests"))';
    expect(formatForm(source, 4)).toBe(`(when (buffer-modified-p)
      (save-buffer)
      (message "Saved the buffer before running the tests"))`);
  });

  it("keeps the comments inside a form", () => {
    const source = "(progn ; first\n (a) ; second\n (b)\n ; last\n)";
    expect(formatForm(source)).toBe(`(progn
  ; first
  (a)
  ; second
  (b)
  ; last
  )`);
  });
});
