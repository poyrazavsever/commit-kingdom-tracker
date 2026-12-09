; Commit Kingdom Desktop's installer additions (electron-builder nsis.include).
;
; Starting with the computer is on from the install itself, so even a silent install (/S, which does not open the app)
; starts Desktop at the next sign-in, hidden in the tray. The value is the one Electron's app.setLoginItemSettings
; writes (its name is the app's AppUserModelID), so the app finds it on its first run and does not write a second one
; (src/main/autostart.ts). An update (isUpdated) leaves it alone: a member who turned it off keeps it off.
!define CK_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define CK_APPROVED_KEY "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
!define CK_RUN_NAME "electron.app.Commit Kingdom Desktop"

!macro customInstall
  ${ifNot} ${isUpdated}
    WriteRegStr HKCU "${CK_RUN_KEY}" "${CK_RUN_NAME}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --hidden'
  ${endIf}
!macroend

; Uninstalling (not updating) takes Desktop out of the computer's startup.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "${CK_RUN_KEY}" "${CK_RUN_NAME}"
    DeleteRegValue HKCU "${CK_APPROVED_KEY}" "${CK_RUN_NAME}"
  ${endIf}
!macroend
