'use strict';
// Asset names and SHA-256 digests verified against upstream GitHub release
// metadata on 2026-10-14. Do not replace these with a moving latest URL.
const asset = (repo, tag, name, sha256) => ({ repo, tag, name, sha256,
  url: `https://github.com/${repo}/releases/download/${tag}/${name}` });
module.exports = {
  'darwin-arm64': {
    nvim: asset('neovim/neovim', 'v0.12.6', 'nvim-macos-arm64.tar.gz', '1dbd148222b051ba6c307c4d17a318ed083df018a4f6a5a0ce46955ffc9ab87b'),
    fd: asset('sharkdp/fd', 'v10.5.0', 'fd-v10.5.0-aarch64-apple-darwin.tar.gz', 'b67e1836c468e42e411984b56e52fa7abec08c2bd22c867398e7cc134aac5e12'),
    rg: asset('BurntSushi/ripgrep', '15.2.0', 'ripgrep-15.2.0-aarch64-apple-darwin.tar.gz', '3750b2e93f37e0c692657da574d7019a101c0084da05a790c83fd335bad973e4'),
    fzf: asset('junegunn/fzf', 'v0.74.5', 'fzf-0.74.5-darwin_arm64.tar.gz', 'ada808c7401b9949ce8842274ac16a6b6193fd32dcada396884a6a9a89e5985a'),
    lazygit: asset('jesseduffield/lazygit', 'v0.66.0', 'lazygit_0.66.0_darwin_arm64.tar.gz', 'e9fe2fe1f1bbc1b4c3214b33e8e0d57a4d6e3c2276aa9aa713f9bcbdc223e65c'),
    'tree-sitter': asset('tree-sitter/tree-sitter', 'v0.27.1', 'tree-sitter-macos-arm64.gz', '46cb97d9a2c52c94e22d9a76c2f1116156b8b61f98360e2a9cce05fcb197cd4d'),
  },
  'darwin-x64': {
    nvim: asset('neovim/neovim', 'v0.12.6', 'nvim-macos-x86_64.tar.gz', '481424f1dbc85f637d57e47d27d042aa9c883e5a4fe9ee64fc4ee9573b221998'),
    fd: asset('sharkdp/fd', 'v10.5.0', 'fd-v10.5.0-x86_64-apple-darwin.tar.gz', '7e31028c62c6955877735d0406807aa484c2a5e6f86235a59e26c29c301da590'),
    rg: asset('BurntSushi/ripgrep', '15.2.0', 'ripgrep-15.2.0-x86_64-apple-darwin.tar.gz', 'af7825fcc69a2afc7a7aea55fc9af90e26421d8f20fe59df32e233c0b8a231c1'),
    fzf: asset('junegunn/fzf', 'v0.74.5', 'fzf-0.74.5-darwin_amd64.tar.gz', 'aca6cab692e6c069e724a43070a448e18586c7c0fdd1139f6d487ec1680599ed'),
    lazygit: asset('jesseduffield/lazygit', 'v0.66.0', 'lazygit_0.66.0_darwin_x86_64.tar.gz', '2b621118f03b8249f0cc6bed378e25bf679e0ef1c97ceed01f92814f5a91a576'),
    'tree-sitter': asset('tree-sitter/tree-sitter', 'v0.27.1', 'tree-sitter-macos-x64.gz', 'b740262cb0f35be64e39b50ad68b020433924a7bcee5ae5c8e40e68d71215647'),
  },
};
