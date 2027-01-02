(define-mode 'files-mode :label "Files" :touch-row '(refresh-files close-buffer))

(define-key files-mode-map "g" 'refresh-files)

(global-set-key "C-x C-j" 'manage-files)
