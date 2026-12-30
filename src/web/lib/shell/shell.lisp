;;; shell.lisp --- the mode of a shell session's buffer
;;
;; The command line takes every plain key, so the mode is isolated: only the
;; keys bound here reach the commands.

(define-mode 'shell-mode :label "Shell" :isolated t)

(let ((map (make-keymap 'shell-ctl-x-map ctl-x-map)))
  (define-key map "k" 'kill-session)
  (define-key shell-mode-map "C-x" map))
(define-key ctl-x-map "t" 'shell)
(define-key ctl-x-map "d" 'open-directory)
(define-key ctl-x-map "C-f" 'find-file)
(define-key shell-mode-map "M-x" 'execute-extended-command)

;; The row under the command line, after Ctrl and Alt.
(setq touch-row '("ESC" "C-x" execute-extended-command switch-to-buffer))
