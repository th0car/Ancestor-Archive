{ pkgs ? import <nixpkgs> {} }:

pkgs.mkShell {
  packages = with pkgs; [
    nodejs_22
    nodePackages.npm-check-updates
    git
  ];

  shellHook = ''
    echo "nix-shell ready: $(node --version) | npm $(npm --version)"
  '';
}
