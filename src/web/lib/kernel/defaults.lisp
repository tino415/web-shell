;;; defaults.lisp --- the keys of the editor's own commands
;;
;; A binding names a key the way Emacs writes it and the command it runs.
;; Put your own in your config: a later binding of the same key wins.

(global-set-key "C-g" 'quit)
(global-set-key "M-x" 'run-command)
(global-set-key "C-x M-x" 'run-command)

;; Buffers
(global-set-key "C-x b" 'switch-to-buffer)
(global-set-key "C-x k" 'close-buffer)
(global-set-key "C-x <left>" 'switch-to-previous-buffer)
(global-set-key "C-x <right>" 'switch-to-next-buffer)

;; Help and evaluation
(global-set-key "M-:" 'evaluate-expression)
(define-key help-map "k" 'describe-key)
(define-key help-map "w" 'find-key)

;; The buttons above the keyboard, after the ones of the buffer's mode.
;; A string is a key, a symbol a command.
(setq touch-row '("ESC" "C-x" run-command switch-to-buffer quit))
