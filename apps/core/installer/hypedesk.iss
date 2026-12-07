; SPDX-License-Identifier: AGPL-3.0-only
; Windows installer for HypeDesk (#225): wraps the folder from `bun run build:exe`
; (dist/hypedesk) in a per-user setup. Built in CI with Inno Setup 6+:
;   iscc /DAppVersion=<apps/core/package.json version> apps/core/installer/hypedesk.iss
; Silent mode for the updater (#227): /VERYSILENT /SUPPRESSMSGBOXES /NORESTART. A running
; HypeDesk is closed through the Restart Manager and relaunched after install; /NOLAUNCH skips
; the relaunch (CI smoke test).
; User data is not here: config and DB live in %APPDATA%\HypeDesk and secrets in the OS keychain,
; so upgrades and uninstalls leave them alone.

#ifndef AppVersion
  #error Pass the version: iscc /DAppVersion=x.y.z hypedesk.iss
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

[Icons]
Name: "{autoprograms}\HypeDesk"; Filename: "{app}\hypedesk.exe"; IconFilename: "{app}\hypedesk.ico"

[Run]
; No skipifsilent: the silent update relaunches the app too.
Filename: "{app}\hypedesk.exe"; Description: "{cm:LaunchProgram,HypeDesk}"; Flags: nowait postinstall; Check: ShouldLaunch

[Code]
function ShouldLaunch: Boolean;
begin
  Result := Pos('/NOLAUNCH', Uppercase(GetCmdTail)) = 0;
end;
