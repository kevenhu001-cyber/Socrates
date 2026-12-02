#!/usr/bin/env bash
set -euo pipefail

version="0.2.126"
file="wasm-bindgen-${version}-x86_64-unknown-linux-musl.tar.gz"
url="https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${version}"
work_dir="/tmp/wasm-bindgen-${version}"
install_dir="${HOME}/.cargo/bin"

mkdir -p "${work_dir}/gh-release" "${install_dir}"
curl --fail --silent --show-error --location "${url}/${file}" \
  --output "${work_dir}/gh-release/${file}"
curl --fail --silent --show-error --location "${url}/${file}.sha256sum" \
  | (cd "${work_dir}" && sha256sum --check -)
tar --extract --gzip --file "${work_dir}/gh-release/${file}" \
  --strip-components=1 --directory "${install_dir}"
chmod +x "${install_dir}/wasm-bindgen"
"${install_dir}/wasm-bindgen" --version
