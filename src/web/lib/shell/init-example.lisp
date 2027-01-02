;;; Your own commands.
;; They are in Menu, Run command, after
;; Load, and at every start of the app.

(defcommand disk-space ()
  "Show how full the disks are."
  :button "Disk"
  (shell-run "df -h"))

(defcommand find-text ((text string "Find: "))
  "Find TEXT in the files under the folder on screen."
  (shell-run "grep -rnI --" text))

(defcommand switch-branch ()
  "Switch the shell's folder to one of its git branches."
  (shell-send "git switch --"
              (completing-read
               "Branch: "
               (shell-lines "git branch --format='%(refname:short)'")
               t)))

;; A button on the row under every screen.
(add-to-list 'touch-row 'disk-space)

;; Ctrl-X, then j.
(define-key ctl-x-map "j" 'disk-space)
