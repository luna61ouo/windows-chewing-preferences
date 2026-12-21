{
  buildNpmPackage,
  cargo-tauri,
  crane,
  lib,
  llvmMingw,
  writeText,
}:
let
  fs = lib.fileset;
  version = (builtins.fromJSON (builtins.readFile ./package.json)).version;
  craneWithToolchain = crane.overrideToolchain (
    p:
    p.rust-bin.stable.latest.default.override {
      targets = [
        "x86_64-pc-windows-gnullvm"
      ];
    }
  );
  craneLib = craneWithToolchain.overrideScope (
    final: prev: {
      stdenvSelector = p: p.clangStdenv;
    }
  );
  frontend = buildNpmPackage {
    pname = "prefs-frontend";
    inherit version;
    src = fs.toSource {
      root = ./.;
      fileset = fs.unions [
        ./index.html
        ./package.json
        ./package-lock.json
        ./tsconfig.json
        ./tsconfig.node.json
        ./vite.config.ts
        ./public
        ./src
      ];
    };
    npmDepsHash = "sha256-NX5QA4aowbuCf1dSJvDvq1WImULkDhp++5mFJ5WCsyI=";
    installPhase = ''
      runHook preInstall
      mkdir -p $out
      cp -r dist/. $out/
      runHook postInstall
    '';
  };
  common = {
    inherit version;
    strictDeps = true;
    RUSTFLAGS = "-Ctarget-feature=+crt-static";
    CARGO_BUILD_TARGET = "x86_64-pc-windows-gnullvm";
    pname = "windows-chewing-preferences";
    nativeBuildInputs = [
      llvmMingw
      cargo-tauri
    ];
    src = fs.toSource {
      root = ./src-tauri;
      fileset = fs.unions [
        ./src-tauri/build.rs
        ./src-tauri/capabilities
        ./src-tauri/Cargo.lock
        ./src-tauri/Cargo.toml
        ./src-tauri/icons
        ./src-tauri/src
        ./src-tauri/tauri.conf.json
      ];
    };
  };
  cargoArtifacts = craneLib.buildDepsOnly common;
  tauriConfig = writeText "tauri-override.json" (
    builtins.toJSON {
      build = {
        frontendDist = "${frontend}";
        beforeBuildCommand = "";
      };
    }
  );
in
craneLib.buildPackage (
  common
  // {
    inherit cargoArtifacts;

    buildPhaseCargoCommand = ''
      cargo tauri build -c ${tauriConfig}
    '';
    installPhaseCommand = ''
      mkdir $out
      cp target/x86_64-pc-windows-gnullvm/release/*.exe $out/
      cp target/x86_64-pc-windows-gnullvm/release/*.dll $out/
    '';
    doNotPostBuildInstallCargoBinaries = true;
    doCheck = false;
  }
)
