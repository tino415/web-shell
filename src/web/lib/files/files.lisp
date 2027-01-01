(define-mode 'files-mode :label "Files" :touch-row '(files-refresh kill-buffer))

(define-key files-mode-map "g" 'files-refresh)

(global-set-key "C-x C-j" 'manage-files)
