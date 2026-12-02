#!/usr/bin/env bash
set -euo pipefail

version="0.2.126"
file="wasm-bindgen-${version}-x86_64-unknown-linux-musl.tar.gz"
url="https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${version}"
work_dir="/tmp"

mkdir -p "${work_dir}/gh-release"
curl --fail --silent --show-error --location "${url}/${file}" \
  --output "${work_dir}/gh-release/${file}"
curl --fail --silent --show-error --location "${url}/${file}.sha256sum" \
  | (cd "${work_dir}" && sha256sum --check -)
tar --extract --gzip --file "${work_dir}/gh-release/${file}" \
  --strip-components=1 --directory "${work_dir}"
chmod +x "${work_dir}/wasm-bindgen"
"${work_dir}/wasm-bindgen" --version
