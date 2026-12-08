/**
 * Metadata rilis resmi Aplikasi Android Ebrystore (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  version: "1.2.1",
  versionCode: 8,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-08",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "Ebrystore-v1.2.1-arm64.apk",
    href: "/downloads/Ebrystore-v1.2.1-arm64.apk",
    sizeLabel: "15,93 MB",
    sha256: "279402a91cbea0cf67e2f91c4758500438056ecd4258168367c7a3f944f9c584",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "Ebrystore-v1.2.1-armeabi-v7a.apk",
    href: "/downloads/Ebrystore-v1.2.1-armeabi-v7a.apk",
    sizeLabel: "15,26 MB",
    sha256: "5c1ab1e15ba9b025f93b0b546274793fbab5898f429aa223e9b658e063c85b3e",
  },
} as const;
