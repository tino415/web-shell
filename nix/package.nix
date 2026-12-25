{
  lib,
  stdenv,
  nodejs_24,
  pnpm_10,
  fetchPnpmDeps,
  pnpmConfigHook,
  python3,
  makeWrapper,
}:

let
  nodejs = nodejs_24;
  pnpm = pnpm_10.override { inherit nodejs; };
in
stdenv.mkDerivation (finalAttrs: {
  pname = "web-shell";
  version = (lib.importJSON ../package.json).version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../package.json
      ../pnpm-lock.yaml
      ../src
      ../svelte.config.js
      ../tsconfig.json
      ../vite.config.ts
    ];
  };

  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname version src;
    inherit pnpm;
    fetcherVersion = 3;
    hash = "sha256-rWxi1lj5ZHwQhd+4Wozyfk4EVWUvHdqJ8nEJff+slMc=";
  };

  nativeBuildInputs = [
    nodejs
    pnpm
    pnpmConfigHook
    python3
    makeWrapper
  ];

  env.npm_config_nodedir = nodejs;

  buildPhase = ''
    runHook preBuild
    pnpm rebuild node-pty
    pnpm build
    pnpm prune --prod --ignore-scripts
    find node_modules/node-pty/build/ -type f ! -name pty.node -delete
    rm -rf node_modules/node-pty/{deps,prebuilds,src,third_party}
    rm -rf node_modules/{.modules.yaml,.pnpm-workspace-state-v1.json,.vite,.vite-temp}
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out/lib/web-shell
    cp -r dist node_modules package.json $out/lib/web-shell/
    makeWrapper ${lib.getExe nodejs} $out/bin/web-shell \
      --add-flags $out/lib/web-shell/dist/server/main.js
    runHook postInstall
  '';

  meta = {
    mainProgram = "web-shell";
    platforms = lib.platforms.linux;
  };
})
