;;; shell-output.lisp --- the mode of a buffer that shows what a line printed

(define-mode 'shell-output-mode
  :label "Output"
  :parent 'text-mode
  :touch-row '(run-again close-buffer search set-mark copy "<left>" "<right>" "<up>" "<down>" move-to-line-start move-to-line-end))

(define-key shell-output-mode-map "g" 'run-again)
(define-key shell-output-mode-map "q" 'close-buffer)
