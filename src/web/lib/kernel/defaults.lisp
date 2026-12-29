;;; defaults.lisp --- the keys of the editor's own commands
;;
;; A binding names a key the way Emacs writes it and the command it runs.
;; Put your own in your config: a later binding of the same key wins.

(global-set-key "C-g" 'keyboard-quit)
(global-set-key "M-x" 'execute-extended-command)
(global-set-key "C-x M-x" 'execute-extended-command)

;; Buffers
(global-set-key "C-x b" 'switch-to-buffer)
(global-set-key "C-x k" 'kill-buffer)
(global-set-key "C-x <left>" 'previous-buffer)
(global-set-key "C-x <right>" 'next-buffer)

;; Help and evaluation
(global-set-key "M-:" 'eval-expression)
(define-key help-map "k" 'describe-key)
(define-key help-map "w" 'where-is)

;; The buttons above the keyboard, after the ones of the buffer's mode.
;; A string is a key, a symbol a command.
(setq touch-row '("ESC" "C-x" execute-extended-command switch-to-buffer keyboard-quit))
