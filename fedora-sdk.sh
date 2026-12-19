# Source locally before building with the optional extracted development RPMs.
sdk="$HOME/.cache/compendium-sdk/usr"
if [ -d "$sdk/lib64/pkgconfig" ]; then
  export LIBRARY_PATH="$sdk/lib64${LIBRARY_PATH:+:$LIBRARY_PATH}"
  export PKG_CONFIG_PATH="$sdk/lib64/pkgconfig:$sdk/share/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
fi
unset sdk
