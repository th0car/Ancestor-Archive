{pkgs ? import <nixpkgs> {}}:
pkgs.mkShell {
  packages = with pkgs; [
    nodejs_22
    npm-check-updates
    git
    exiftool
    imagemagick
    python3
    pkg-config
    cairo
    pango
    libpng
    pixman
    giflib
    libjpeg
    libwebp
    freetype
    glib
    util-linux
    libuuid
    e2fsprogs
    libxcb
    libxkbcommon
  ];

  shellHook = ''
    export LD_LIBRARY_PATH=${pkgs.lib.makeLibraryPath (with pkgs; [
      cairo libpng pixman giflib libjpeg libwebp freetype glib
      util-linux libuuid e2fsprogs
    ])}:''${LD_LIBRARY_PATH:-}
    echo "nix-shell ready: $(node --version) | npm $(npm --version)"
  '';
}
