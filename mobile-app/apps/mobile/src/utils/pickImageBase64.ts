import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { showToast } from "../components/FeedbackHost";

export interface PickedBase64Image {
  uri: string;
  base64: string;
  mimeType: string;
  fileName: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === "function") {
    return btoa(binary);
  }
  return "";
}

/**
 * Pemilih gambar lintas-platform (Android, iOS, & Expo Web) yang mengembalikan base64 bersih
 * siap dikirim ke endpoint API bervalidasi magic-byte & strip EXIF.
 */
export async function pickImageAsBase64(maxBytes = 3 * 1024 * 1024): Promise<PickedBase64Image | null> {
  if (Platform.OS !== "web") {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      showToast({
        title: "Izin galeri dibutuhkan",
        message: "Aktifkan akses galeri perangkat untuk memilih gambar.",
        kind: "error",
      });
      return null;
    }
  }

  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.84,
    base64: true,
    allowsMultipleSelection: false,
  });

  if (res.canceled || !res.assets?.[0]) {
    return null;
  }

  const asset = res.assets[0];
  if (asset.fileSize && asset.fileSize > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    showToast({
      title: "Ukuran terlalu besar",
      message: `Pilih gambar dengan ukuran maksimal ${maxMb} MB.`,
      kind: "error",
    });
    return null;
  }

  let base64 = asset.base64 ?? "";
  if (!base64 && asset.uri) {
    if (asset.uri.startsWith("data:")) {
      const commaIdx = asset.uri.indexOf(",");
      if (commaIdx !== -1) base64 = asset.uri.slice(commaIdx + 1);
    } else {
      const fetched = await fetch(asset.uri);
      const buf = await fetched.arrayBuffer();
      if (buf.byteLength > maxBytes) {
        const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
        showToast({
          title: "Ukuran terlalu besar",
          message: `Pilih gambar dengan ukuran maksimal ${maxMb} MB.`,
          kind: "error",
        });
        return null;
      }
      base64 = arrayBufferToBase64(buf);
    }
  }

  if (!base64) {
    showToast({
      title: "Gagal membaca gambar",
      message: "Coba pilih berkas JPG, PNG, atau WEBP lain.",
      kind: "error",
    });
    return null;
  }

  return {
    uri: asset.uri,
    base64,
    mimeType: asset.mimeType ?? "image/jpeg",
    fileName: asset.fileName ?? "image.jpg",
  };
}
