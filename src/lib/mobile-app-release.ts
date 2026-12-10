/**
 * Metadata rilis resmi Aplikasi Android Teras Sosial (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  appName: "Teras Sosial",
  version: "1.4.3",
  versionCode: 14,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-10",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "TerasSosial-v1.4.3-arm64.apk",
    href: "/downloads/TerasSosial-v1.4.3-arm64.apk",
    sizeLabel: "16,04 MB",
    sha256: "cc4422a4d52da4884769662d56810528427f973e07d1083368ea2ee2d3d5ff2c",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "TerasSosial-v1.4.3-armeabi-v7a.apk",
    href: "/downloads/TerasSosial-v1.4.3-armeabi-v7a.apk",
    sizeLabel: "15,37 MB",
    sha256: "23b18775c7f6bfdc38bcc9533fa33047369ea380cad01a77cd6b542aef4869ba",
  },
} as const;
