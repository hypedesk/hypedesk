; SPDX-License-Identifier: AGPL-3.0-only
; Windows installer for HypeDesk (#225, #246): wraps the folder from `bun run build:exe`
; (dist/hypedesk: hypedesk-core.exe, dashboard/) plus the desktop app HypeDesk.exe that CI copies
; in from apps/desktop, in a per-user setup. Built in CI with Inno Setup 6.1+:
;   iscc /DAppVersion=<apps/core/package.json version> apps/core/installer/hypedesk.iss
; Silent mode for the updater (#227): /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /RESTARTCORE. A
; running HypeDesk (the app and the core: both exes are in {app}) is closed through the Restart
; Manager, and setup relaunches exactly what was running (#291): the core alone stays headless, the
; app comes back with its core. Nothing running launches the app, except a silent setup over an
; existing install: that is the updater, whose core already stopped. /RESTARTCORE: the core was
; running (the updater stops it before setup can see it). /NOLAUNCH skips the
; relaunch (CI smoke test). The WebView2 bootstrapper ships inside (prerelease.yml downloads it).
; User data is not here: config and DB live in %APPDATA%\HypeDesk and secrets in the OS keychain,
; so upgrades and uninstalls leave them alone.

#ifndef AppVersion
  #error Pass the version: iscc /DAppVersion=x.y.z hypedesk.iss
#endif
#if !FileExists(SourcePath + "..\dist\hypedesk\HypeDesk.exe")
  #error Copy the desktop app (apps/desktop: cargo build --release) to dist\hypedesk\HypeDesk.exe first
#endif
#if !FileExists(SourcePath + "..\dist\MicrosoftEdgeWebview2Setup.exe")
  #error Download the WebView2 Evergreen Bootstrapper to dist\MicrosoftEdgeWebview2Setup.exe first (see prerelease.yml)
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
; We relaunch what was running ourselves in [Run], so the Restart Manager does not.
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
; Microsoft's WebView2 Evergreen Bootstrapper, unmodified; only run when the runtime is missing.
Source: "..\dist\MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy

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
; The core alone (it never opens a window, #291): for the OBS docks or the phone (BRIEF §3).
Name: "{autoprograms}\HypeDesk Server"; Filename: "{app}\hypedesk-core.exe"; IconFilename: "{app}\hypedesk.ico"

[Run]
; No skipifsilent: the silent update relaunches what was running. The app starts its own core, so
; the core is launched here only when it ran without the app (no race for the port).
Filename: "{app}\hypedesk-core.exe"; Flags: nowait; Check: LaunchCore
Filename: "{app}\HypeDesk.exe"; Description: "{cm:LaunchProgram,HypeDesk}"; Flags: nowait postinstall; Check: LaunchApp

[Code]
// The app's window is a WebView2. Windows 11 ships the runtime; Windows 10 may not. Detection and
// install as documented in
// https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution
// ("Detect if a WebView2 Runtime is already installed"): pv under the Evergreen client GUID,
// per-machine (WOW6432Node on 64-bit Windows) or per-user; missing, empty or 0.0.0.0 = not installed.
const
  WebView2Key = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  // Evergreen Bootstrapper (developer.microsoft.com/microsoft-edge/webview2, "Get the Link").
  WebView2Link = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';

var
  CoreWasRunning, AppWasRunning, WebView2Failed, Prepared, Installed: Boolean;

function HasParam(Name: String): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do
    if CompareText(ParamStr(I), Name) = 0 then Result := True;
end;

function LaunchCore: Boolean;
begin
  Result := not HasParam('/NOLAUNCH') and CoreWasRunning and not AppWasRunning;
end;

function LaunchApp: Boolean;
begin
  Result := not HasParam('/NOLAUNCH') and (AppWasRunning or not CoreWasRunning);
end;

// Whether {app}\Exe runs, matched by full path so another install or user does not count (WMI
// gives the path of our own processes only). Paths compare case-insensitively, so the core of
// 0.1.0-alpha.6 and earlier ({app}\hypedesk.exe) counts as the app: those users get the app back,
// as their update always did.
function IsRunning(Exe: String): Boolean;
var
  Locator, Service, Procs, Path: Variant;
  I: Integer;
begin
  Result := False;
  try
    Locator := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Locator.ConnectServer('.', 'root\CIMV2');
    Procs := Service.ExecQuery('SELECT ExecutablePath FROM Win32_Process WHERE Name = ''' + Exe + '''');
    for I := 0 to Procs.Count - 1 do
    begin
      Path := Procs.ItemIndex(I).ExecutablePath;
      if not VarIsNull(Path) and (CompareText(Path, ExpandConstant('{app}\' + Exe)) = 0) then
        Result := True;
    end;
  except
    Log('Could not list running processes: ' + GetExceptionMessage);
  end;
  Log(Exe + ' running: ' + IntToStr(Ord(Result)));
end;

function HasVersion(Root: Integer; Key: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

// /TESTNOWEBVIEW2 (CI smoke test only) acts as if the runtime were missing and could not be installed.
function WebView2Installed: Boolean;
begin
  if HasParam('/TESTNOWEBVIEW2') then
  begin
    Result := False;
    Exit;
  end;
  Result := HasVersion(HKLM, 'SOFTWARE\WOW6432Node\' + WebView2Key) or
    HasVersion(HKLM, 'SOFTWARE\' + WebView2Key) or
    HasVersion(HKCU, 'Software\' + WebView2Key);
end;

// Runs before the Restart Manager closes anything, so this is where we see what runs (#291). The
// app cannot open without WebView2: the bundled bootstrapper installs it (per-user without admin;
// it downloads the runtime). If it is still missing, a server-only user (the core ran without the
// app) updates anyway, since the core does not need it and the app is not launched. Anyone else
// stops here (silent: exit code 7, the message in the log) instead of getting an app that cannot
// open.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  Prepared := True;
  AppWasRunning := IsRunning('HypeDesk.exe');
  // Only the in-app updater runs setup silently over an install with nothing running: the core
  // that launched it has already stopped. 0.1.0-alpha.7's updater does not pass /RESTARTCORE, so
  // infer it; the FileExists keeps alpha.6 installs (no hypedesk-core.exe) on the app.
  CoreWasRunning := HasParam('/RESTARTCORE') or IsRunning('hypedesk-core.exe') or
    (WizardSilent and not AppWasRunning and FileExists(ExpandConstant('{app}\hypedesk-core.exe')));
  if WebView2Installed then Exit;
  if not HasParam('/TESTNOWEBVIEW2') then
  begin
    ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
    if Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '', SW_HIDE,
      ewWaitUntilTerminated, Code) then
      Log('WebView2 setup exited with ' + IntToStr(Code))
    else
      Log('WebView2 setup did not start: ' + SysErrorMessage(Code));
  end;
  if WebView2Installed then Exit;
  if CoreWasRunning and not AppWasRunning then
  begin
    Log('Warning: no WebView2 Runtime. Updating the server anyway; the app will not open until it is installed from ' + WebView2Link);
    Exit;
  end;
  WebView2Failed := True;
  Result := 'HypeDesk needs the Microsoft Edge WebView2 Runtime, and it could not be installed ' +
    '(it needs an internet connection). Install it from ' + WebView2Link + ', then run this setup again.';
  Log(Result);
end;

// The core's data folder, as the core computes it (%APPDATA%\HypeDesk).
function FailedMarker: String;
begin
  Result := GetEnv('APPDATA');
  if Result = '' then Result := ExpandConstant('{userappdata}');
  Result := Result + '\HypeDesk\update-failed.json';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    Installed := True;
    DeleteFile(FailedMarker);
  end;
end;

// Setup stopped after PrepareToInstall without installing: leave a marker the core reads on start,
// so the dashboard says why (the updater's core stopped before it could see the exit code), and
// start the installed core again so a server-only user is not left without HypeDesk.
procedure DeinitializeSetup;
var
  Code: Integer;
  Reason: String;
begin
  if not Prepared or Installed then Exit;
  if WebView2Failed then Reason := 'webview2' else Reason := 'setup';
  // Only over an existing install: a failed first install has no core to read the marker.
  if FileExists(ExpandConstant('{app}\hypedesk-core.exe')) then
  begin
    ForceDirectories(ExtractFileDir(FailedMarker));
    if not SaveStringToFile(FailedMarker, '{"version":"{#AppVersion}","reason":"' + Reason +
      '","at":"' + GetDateTimeString('yyyy/mm/dd hh:nn:ss', '-', ':') + '"}', False) then
      Log('Could not write ' + FailedMarker);
  end;
  if CoreWasRunning and not HasParam('/NOLAUNCH') then
    Exec(ExpandConstant('{app}\hypedesk-core.exe'), '', '', SW_HIDE, ewNoWait, Code);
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
