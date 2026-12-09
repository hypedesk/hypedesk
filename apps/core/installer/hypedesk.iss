; SPDX-License-Identifier: AGPL-3.0-only
; Windows installer for HypeDesk (#225, #246): wraps the folder from `bun run build:exe`
; (dist/hypedesk: hypedesk-core.exe, dashboard/) plus the desktop app HypeDesk.exe that CI copies
; in from apps/desktop, in a per-user setup. Built in CI with Inno Setup 6.1+:
;   iscc /DAppVersion=<apps/core/package.json version> apps/core/installer/hypedesk.iss
; Silent mode for the updater (#227): /VERYSILENT /SUPPRESSMSGBOXES /NORESTART. A running
; HypeDesk (the app and the core: both exes are in {app}) is closed through the Restart Manager
; and the app is relaunched after install; /NOLAUNCH skips the relaunch (CI smoke test).
; User data is not here: config and DB live in %APPDATA%\HypeDesk and secrets in the OS keychain,
; so upgrades and uninstalls leave them alone.

#ifndef AppVersion
  #error Pass the version: iscc /DAppVersion=x.y.z hypedesk.iss
#endif
#if !FileExists(SourcePath + "..\dist\hypedesk\HypeDesk.exe")
  #error Copy the desktop app (apps/desktop: cargo build --release) to dist\hypedesk\HypeDesk.exe first
#endif
; Windows file versions are numeric: 0.1.0-alpha.1 -> 0.1.0.
#define NumVersion Copy(AppVersion, 1, Pos("-", AppVersion + "-") - 1)

[Setup]
; Never change AppId: upgrades find the existing install through it.
AppId={{2F42E100-1040-49B0-AF2F-F7163C484FF8}
AppName=HypeDesk
AppVersion={#AppVersion}
AppVerName=HypeDesk {#AppVersion}
AppPublisher=HypeDesk
AppPublisherURL=https://github.com/hypedesk/hypedesk
AppSupportURL=https://github.com/hypedesk/hypedesk/issues
VersionInfoVersion={#NumVersion}
VersionInfoProductTextVersion={#AppVersion}
; Per-user, no admin.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\HypeDesk
DisableDirPage=yes
DefaultGroupName=HypeDesk
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=hypedesk.ico
UninstallDisplayIcon={app}\hypedesk.ico
UninstallDisplayName=HypeDesk
; Close a running HypeDesk (files in use) before replacing it; force if it does not answer.
; We relaunch it ourselves in [Run], so the Restart Manager does not.
CloseApplications=force
RestartApplications=no
OutputDir=..\dist
OutputBaseFilename=HypeDesk-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Files]
Source: "..\dist\hypedesk\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "hypedesk.ico"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
; The dashboard build has hashed file names: drop the old ones on upgrade.
Type: filesandordirs; Name: "{app}\dashboard"
; Up to 0.1.0-alpha.6 the core was hypedesk.exe. File names are case-insensitive, so HypeDesk.exe
; (the app) would overwrite it but keep the old lowercase name: delete it first. On later updates
; this matches the app's own HypeDesk.exe too, which [Files] installs again right after.
Type: files; Name: "{app}\hypedesk.exe"

[Icons]
; Same name as the old core shortcut, so an upgrade repoints it to the app.
Name: "{autoprograms}\HypeDesk"; Filename: "{app}\HypeDesk.exe"; IconFilename: "{app}\hypedesk.ico"
; The core alone, no window: for the OBS docks or the phone (BRIEF §3).
Name: "{autoprograms}\HypeDesk Server"; Filename: "{app}\hypedesk-core.exe"; Parameters: "--no-window"; IconFilename: "{app}\hypedesk.ico"

[Run]
; No skipifsilent: the silent update relaunches the app too (it starts the core).
Filename: "{app}\HypeDesk.exe"; Description: "{cm:LaunchProgram,HypeDesk}"; Flags: nowait postinstall; Check: ShouldLaunch

[Code]
// The app's window is a WebView2. Windows 11 ships the runtime; Windows 10 may not. Detection and
// install as documented in
// https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution
// ("Detect if a WebView2 Runtime is already installed"): pv under the Evergreen client GUID,
// per-machine (WOW6432Node on 64-bit Windows) or per-user; missing, empty or 0.0.0.0 = not installed.
const
  WebView2Key = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  // Evergreen Bootstrapper (developer.microsoft.com/microsoft-edge/webview2, "Get the Link").
  WebView2Bootstrapper = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';

function ShouldLaunch: Boolean;
begin
  Result := Pos('/NOLAUNCH', Uppercase(GetCmdTail)) = 0;
end;

function HasVersion(Root: Integer; Key: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

function WebView2Installed: Boolean;
begin
  Result := HasVersion(HKLM, 'SOFTWARE\WOW6432Node\' + WebView2Key) or
    HasVersion(HKLM, 'SOFTWARE\' + WebView2Key) or
    HasVersion(HKCU, 'Software\' + WebView2Key);
end;

// Runs in silent updates too. Without admin rights the bootstrapper installs per-user. A failure
// (offline) does not stop the install: the core and the OBS docks work without WebView2, and the
// next update tries again.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if WebView2Installed then Exit;
  try
    DownloadTemporaryFile(WebView2Bootstrapper, 'MicrosoftEdgeWebview2Setup.exe', '', nil);
    if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '',
      SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
      RaiseException('the WebView2 setup exited with ' + IntToStr(Code));
  except
    Log('WebView2 install failed: ' + GetExceptionMessage);
    SuppressibleMsgBox('HypeDesk needs the Microsoft Edge WebView2 Runtime, which could not be installed (' +
      GetExceptionMessage + '). Install it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 ' +
      'and start HypeDesk again.', mbError, MB_OK, IDOK);
  end;
end;

// "Start with Windows" in the app's tray (tauri-plugin-autostart 2.7 via auto-launch 0.6) writes a
// Run value named after productName ("HypeDesk") and may mark it in StartupApproved\Run. Drop both
// so Windows does not try to start a removed exe at sign-in.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'HypeDesk');
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run', 'HypeDesk');
  end;
end;
