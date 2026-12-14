; Slate Universal Preview NSIS Installer Hooks
; Handles optional Explorer context-menu registration and clean per-user HKCU removal on uninstall.

!macro customInstall
  ; Register non-intrusive Explorer "Preview with Slate" & "Open in Slate Universal Preview" entries under HKCU
  WriteRegStr HKCU "Software\Classes\*\shell\SlateUniversalPreview.Quick" "" "Preview with Slate"
  WriteRegStr HKCU "Software\Classes\*\shell\SlateUniversalPreview.Quick" "Icon" "$INSTDIR\Slate Universal Preview.exe,0"
  WriteRegStr HKCU "Software\Classes\*\shell\SlateUniversalPreview.Quick\command" "" '"$INSTDIR\Slate Universal Preview.exe" --quick "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\SlateUniversalPreview.Open" "" "Open in Slate Universal Preview"
  WriteRegStr HKCU "Software\Classes\*\shell\SlateUniversalPreview.Open" "Icon" "$INSTDIR\Slate Universal Preview.exe,0"
  WriteRegStr HKCU "Software\Classes\*\shell\SlateUniversalPreview.Open\command" "" '"$INSTDIR\Slate Universal Preview.exe" --workspace "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\SlateUniversalPreview.Quick"
  DeleteRegKey HKCU "Software\Classes\*\shell\SlateUniversalPreview.Open"
  DeleteRegKey HKCU "Software\Classes\*\shell\SlateUniversalPreview.Inspect"
  DeleteRegKey HKCU "Software\Classes\*\shell\SlateUniversalPreview.Compare"
!macroend
