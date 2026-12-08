/**
 * Metadata rilis resmi Aplikasi Android Ebrystore (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  version: "1.3.1",
  versionCode: 10,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-09",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "Ebrystore-v1.3.1-arm64.apk",
    href: "/downloads/Ebrystore-v1.3.1-arm64.apk",
    sizeLabel: "15,94 MB",
    sha256: "a09fc110099f07fbd2c301a6e0fc2906dd63ea4d496627bab986ddb53dfefbaf",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "Ebrystore-v1.3.1-armeabi-v7a.apk",
    href: "/downloads/Ebrystore-v1.3.1-armeabi-v7a.apk",
    sizeLabel: "15,27 MB",
    sha256: "998305131d0725d79d236d98a4b0380488bc862273e28e5b362f95bc30e9df0a",
  },
} as const;
