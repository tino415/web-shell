;;; Your own commands.
;; They are in Menu, Run a command, after
;; Load, and at every start of the app.

(defcommand disk-space ()
  "Show how full the disks are."
  :label "Disk"
  (shell-run "df -h"))

(defcommand find-text ((text string "Find: "))
  "Find TEXT in the files under the folder of the shell."
  :label "Find text"
  (shell-run "grep -rnI --" text))

(defcommand switch-branch ()
  "Switch the shell's folder to one of its git branches."
  :label "Switch branch"
  (shell-run "git switch --"
             (completing-read
              "Branch: "
              (shell-lines "git branch --format='%(refname:short)'")
              t)))

;; A button on the row under every screen.
(add-to-list 'touch-row 'disk-space)

;; Ctrl-X, then j.
(define-key ctl-x-map "j" 'disk-space)

(defcommand switch-branch ()
  "Switch the shell's folder to one of its git branches."
  :label "Switch branch"
  (shell-run "git switch --"
             (completing-read
              "Branch: "
              (shell-lines "git branch --format='%(refname:short)'")
              t)))

(add-to-list 'touch-row 'switch-branch)

(defcommand show-commit ()
  "Show one of the last 30 commits of the shell's folder."
  :label "Show commit"
  (let ((picked (completing-read "Commit: "
                                 (shell-lines "git log -n 30 --format='%s %h'")
                                 t)))
    (shell-run "git --no-pager show --stat" (car (last (split-string picked))))))

(defcommand push-this-branch ()
  "Put the push of the branch you are on onto the command line."
  :label "Push branch"
  (shell-insert "git push -u origin"
                (or (car (shell-lines "git branch --show-current"))
                    (user-error "No branch is checked out"))))

(define-key ctl-x-map "f" 'find-file)
(add-to-list 'touch-row 'save-buffer)
(defcommand open-notes ()
  :label "Notes"
  (find-file "~/notes.md"))
(add-to-list 'touch-row 'open-notes)
