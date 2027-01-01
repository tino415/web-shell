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
