;;; shell.lisp --- the mode of a shell session's buffer
;;
;; The command line takes every plain key, so the mode is isolated: only the
;; keys bound here reach the commands.

(define-mode 'shell-mode :label "Shell" :isolated t)

(define-key shell-mode-map "C-x" (make-keymap 'shell-ctl-x-map ctl-x-map))
(define-key ctl-x-map "t" 'start-shell)
(define-key ctl-x-map "d" 'open-folder)
(define-key ctl-x-map "C-f" 'open-file)
(define-key shell-mode-map "M-x" 'run-command)
(global-set-key "M-!" 'shell-run)
(define-key shell-mode-map "M-!" 'shell-run)
