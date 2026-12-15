import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import Svg, { Circle, Path } from "react-native-svg";
import {
  Copy,
  Crosshair,
  ExternalLink,
  MapPin,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  Search,
  SendHorizontal,
  X,
} from "lucide-react-native";
import { safeExternalHref, type ChatAttachmentDTO } from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { SocialBottomSheet } from "./SocialBottomSheet";
import { flashCheckPill } from "./FeedbackHost";

const TILE_SIZE = 256;
const DEFAULT_ZOOM = 16;
const MIN_ZOOM = 11;
const MAX_ZOOM = 18;
const FALLBACK_CENTER = { lat: -6.175392, lng: 106.827153 }; // Monas, Jakarta

export type SharedLocationPayload = {
  lat: number;
  lng: number;
  label?: string;
  address?: string;
};

type GeocodeSearchResult = {
  lat: number;
  lng: number;
  label: string;
  address: string;
};

/** Konversi koordinat (lat, lng) ke piksel dunia Web Mercator pada zoom tertentu. */
export function latLngToWorldPixels(lat: number, lng: number, zoom: number) {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const clampedLng = Math.max(-180, Math.min(180, lng));
  const scale = TILE_SIZE * 2 ** zoom;
  const x = ((clampedLng + 180) / 360) * scale;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** Konversi balik piksel dunia Web Mercator ke koordinat (lat, lng). */
export function worldPixelsToLatLng(x: number, y: number, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const wrappedX = ((x % scale) + scale) % scale;
  const clampedY = Math.max(0, Math.min(scale, y));
  const lng = (wrappedX / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * clampedY) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Number(Math.max(-85, Math.min(85, lat)).toFixed(6)),
    lng: Number(Math.max(-180, Math.min(180, lng)).toFixed(6)),
  };
}

/**
 * Parsing instan koordinat mentah ("-6.2088, 106.8456") atau tautan Google Maps
 * ("@lat,lng", "?q=lat,lng", "ll=lat,lng") tanpa perlu request jaringan.
 */
export function parseCoordinateOrMapsInput(raw: string): { lat: number; lng: number } | null {
  const input = raw.trim();
  if (!input) return null;

  const patterns = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|query|center)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i,
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/,
  ];
  for (const re of patterns) {
    const m = input.match(re);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    ) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }
  return null;
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

function buildTileUrl(provider: "carto" | "osm", z: number, tx: number, ty: number): string | null {
  const max = 2 ** z;
  const wrappedX = ((tx % max) + max) % max;
  if (ty < 0 || ty >= max) return null;
  if (provider === "carto") {
    const sub = ["a", "b", "c"][Math.abs(wrappedX + ty) % 3] ?? "a";
    return `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${z}/${wrappedX}/${ty}@2x.png`;
  }
  return `https://tile.openstreetmap.org/${z}/${wrappedX}/${ty}.png`;
}

const MapRasterTile = React.memo(function MapRasterTile({
  z,
  tx,
  ty,
  isDark,
}: {
  z: number;
  tx: number;
  ty: number;
  isDark: boolean;
}) {
  const [stage, setStage] = useState<"carto" | "osm" | "none">("carto");

  useEffect(() => {
    setStage("carto");
  }, [z, tx, ty]);

  const uri = stage === "none" ? null : buildTileUrl(stage, z, tx, ty);
  const placeholderBg = isDark ? "#1C2930" : "#E5ECE6";

  if (!uri) {
    return <View style={[styles.tileBox, { backgroundColor: placeholderBg }]} />;
  }

  return (
    <Image
      source={{ uri }}
      style={[styles.tileBox, { backgroundColor: placeholderBg }]}
      contentFit="cover"
      cachePolicy="memory-disk"
      onError={() => setStage((curr) => (curr === "carto" ? "osm" : "none"))}
    />
  );
});

function CenterMapPin({ lifted }: { lifted: boolean }) {
  return (
    <View pointerEvents="none" style={styles.centerPinWrap}>
      <View
        style={{
          transform: [{ translateY: lifted ? -6 : 0 }, { scale: lifted ? 1.07 : 1 }],
        }}
      >
        <Svg width={30} height={40} viewBox="0 0 32 42">
          <Path
            d="M16 1C8.27 1 2 7.27 2 15c0 10.5 14 25.5 14 25.5S30 25.5 30 15C30 7.27 23.73 1 16 1z"
            fill="#E53935"
            stroke="#FFFFFF"
            strokeWidth={2.2}
          />
          <Circle cx={16} cy={14.5} r={5} fill="#FFFFFF" />
        </Svg>
      </View>
      <View
        style={[
          styles.pinShadow,
          {
            opacity: lifted ? 0.25 : 0.42,
            transform: [{ scaleX: lifted ? 0.78 : 1 }],
          },
        ]}
      />
    </View>
  );
}

/**
 * Viewport peta jalan berbasis raster tile Carto Voyager @2x + fallback OSM.
 * Tanpa API key berbayar, identik dengan website Ebrystore, ringan di Web & APK.
 */
export function LocationTileViewport({
  lat,
  lng,
  zoom = DEFAULT_ZOOM,
  height = 140,
  interactive = false,
  onChangeCoords,
  overlayTopLeft,
  overlayTopRight,
}: {
  lat: number;
  lng: number;
  zoom?: number;
  height?: number;
  interactive?: boolean;
  onChangeCoords?: (next: { lat: number; lng: number }) => void;
  overlayTopLeft?: React.ReactNode;
  overlayTopRight?: React.ReactNode;
}) {
  const { isDark } = useTheme();
  const [size, setSize] = useState({ width: 280, height });
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);

  const latestRef = useRef({ lat, lng, zoom, interactive, onChangeCoords });
  latestRef.current = { lat, lng, zoom, interactive, onChangeCoords };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => latestRef.current.interactive,
        onMoveShouldSetPanResponder: (_evt, g) =>
          latestRef.current.interactive && (Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2),
        onPanResponderGrant: () => {
          if (latestRef.current.interactive) setDrag({ x: 0, y: 0 });
        },
        onPanResponderMove: (_evt, g) => {
          if (latestRef.current.interactive) setDrag({ x: g.dx, y: g.dy });
        },
        onPanResponderRelease: (_evt, g) => {
          setDrag(null);
          const { lat: cLat, lng: cLng, zoom: cZoom, onChangeCoords: cb } = latestRef.current;
          if (!cb || (Math.abs(g.dx) < 3 && Math.abs(g.dy) < 3)) return;
          const world = latLngToWorldPixels(cLat, cLng, cZoom);
          const next = worldPixelsToLatLng(world.x - g.dx, world.y - g.dy, cZoom);
          cb(next);
        },
        onPanResponderTerminate: () => setDrag(null),
      }),
    [],
  );

  const world = latLngToWorldPixels(lat, lng, zoom);
  const cx = Math.floor(world.x / TILE_SIZE);
  const cy = Math.floor(world.y / TILE_SIZE);
  const ox = world.x - cx * TILE_SIZE;
  const oy = world.y - cy * TILE_SIZE;

  const gridLeft = size.width / 2 - (TILE_SIZE + ox) + (drag?.x ?? 0);
  const gridTop = size.height / 2 - (TILE_SIZE + oy) + (drag?.y ?? 0);

  const offsets = [-1, 0, 1];
  const isLifted = Boolean(drag && (Math.abs(drag.x) > 3 || Math.abs(drag.y) > 3));

  return (
    <View
      onLayout={(e) => {
        const { width, height: h } = e.nativeEvent.layout;
        if (width > 0 && h > 0 && (Math.abs(width - size.width) > 1 || Math.abs(h - size.height) > 1)) {
          setSize({ width, height: h });
        }
      }}
      style={[
        styles.mapViewport,
        {
          height,
          backgroundColor: isDark ? "#1C2930" : "#E5ECE6",
        },
      ]}
      {...(interactive ? panResponder.panHandlers : {})}
    >
      <View
        pointerEvents="none"
        style={[
          styles.tileGrid,
          {
            left: gridLeft,
            top: gridTop,
            opacity: isDark ? 0.88 : 1,
          },
        ]}
      >
        {offsets.map((dy) => (
          <View key={`row-${dy}`} style={styles.tileRow}>
            {offsets.map((dx) => (
              <MapRasterTile
                key={`${zoom}-${cx + dx}-${cy + dy}`}
                z={zoom}
                tx={cx + dx}
                ty={cy + dy}
                isDark={isDark}
              />
            ))}
          </View>
        ))}
      </View>

      <CenterMapPin lifted={isLifted} />

      {overlayTopLeft ? <View style={styles.overlayTopLeft}>{overlayTopLeft}</View> : null}
      {overlayTopRight ? <View style={styles.overlayTopRight}>{overlayTopRight}</View> : null}

      <View pointerEvents="none" style={styles.attributionBadge}>
        <Text style={styles.attributionText}>© OSM · CARTO</Text>
      </View>
    </View>
  );
}

/**
 * Kartu pesan lokasi gaya WhatsApp di dalam gelembung chat:
 * pratinjau peta tile + pin merah + nama lokasi & alamat + tombol Google Maps & Salin.
 */
export function ChatLocationBubbleCard({
  attachment,
  mine,
  onOpenViewer,
}: {
  attachment: Extract<ChatAttachmentDTO, { kind: "location" }>;
  mine: boolean;
  onOpenViewer?: (loc: SharedLocationPayload) => void;
}) {
  const { colors, isDark } = useTheme();
  const title = attachment.label?.trim() || "Lokasi dibagikan";
  const coords = `${attachment.lat.toFixed(5)}, ${attachment.lng.toFixed(5)}`;
  const address = attachment.address?.trim() || coords;
  const gmapsUrl = buildGoogleMapsUrl(attachment.lat, attachment.lng);

  const handleOpenGoogleMaps = useCallback(() => {
    hapticTick();
    const safe = safeExternalHref(gmapsUrl);
    if (safe) void Linking.openURL(safe);
  }, [gmapsUrl]);

  const handleCopy = useCallback(async () => {
    hapticTick();
    await Clipboard.setStringAsync(`${title}\n${address}\n${gmapsUrl}`);
    flashCheckPill("Lokasi & tautan disalin");
  }, [title, address, gmapsUrl]);

  const surfaceBg = mine
    ? isDark
      ? "rgba(0,0,0,0.22)"
      : "rgba(0,0,0,0.14)"
    : isDark
      ? "#15181F"
      : "#F7F9FB";
  const dividerColor = mine
    ? "rgba(255,255,255,0.16)"
    : isDark
      ? "rgba(255,255,255,0.08)"
      : "#E6EBF0";
  const primaryText = mine ? "#FFFFFF" : colors.foreground;
  const secondaryText = mine ? "rgba(255,255,255,0.78)" : colors.mutedForeground;
  const actionTint = mine ? "#CCFBF1" : isDark ? "#2DD4BF" : "#0E7C71";

  return (
    <View style={[styles.bubbleCard, { backgroundColor: surfaceBg, borderColor: dividerColor }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Lihat peta penuh untuk ${title}`}
        onPress={() => {
          hapticTick();
          if (onOpenViewer) {
            onOpenViewer({
              lat: attachment.lat,
              lng: attachment.lng,
              label: attachment.label,
              address: attachment.address,
            });
          } else {
            handleOpenGoogleMaps();
          }
        }}
        style={({ pressed }) => [pressed && { opacity: 0.92 }]}
      >
        <LocationTileViewport
          lat={attachment.lat}
          lng={attachment.lng}
          zoom={16}
          height={138}
          overlayTopRight={
            <View style={styles.previewMapChip}>
              <Maximize2 size={11} color="#FFFFFF" strokeWidth={2.2} />
              <Text style={styles.previewMapChipText}>Lihat peta</Text>
            </View>
          }
        />
      </Pressable>

      <View style={styles.bubbleCardInfo}>
        <View style={styles.bubbleTitleRow}>
          <MapPin size={14} color="#EF4444" strokeWidth={2.3} />
          <Text style={[styles.bubbleCardTitle, { color: primaryText }]} numberOfLines={1}>
            {title}
          </Text>
        </View>
        <Text style={[styles.bubbleCardAddr, { color: secondaryText }]} numberOfLines={2}>
          {address}
        </Text>
      </View>

      <View style={[styles.bubbleCardActions, { borderTopColor: dividerColor }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka di Google Maps"
          onPress={handleOpenGoogleMaps}
          style={({ pressed }) => [styles.bubbleActionBtn, pressed && { opacity: 0.65 }]}
        >
          <ExternalLink size={13} color={actionTint} strokeWidth={2.2} />
          <Text style={[styles.bubbleActionText, { color: actionTint }]}>Google Maps</Text>
        </Pressable>
        <View style={[styles.bubbleActionDivider, { backgroundColor: dividerColor }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Salin lokasi"
          onPress={() => void handleCopy()}
          style={({ pressed }) => [styles.bubbleActionBtn, pressed && { opacity: 0.65 }]}
        >
          <Copy size={13} color={actionTint} strokeWidth={2.1} />
          <Text style={[styles.bubbleActionText, { color: actionTint }]}>Salin</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Sheet penampil peta interaktif penuh saat pengguna mengetuk kartu lokasi di chat.
 */
export function ChatLocationViewerSheet({
  location,
  onClose,
}: {
  location: SharedLocationPayload | null;
  onClose: () => void;
}) {
  const { colors, isDark } = useTheme();
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [viewCoords, setViewCoords] = useState(FALLBACK_CENTER);

  useEffect(() => {
    if (location) {
      setViewCoords({ lat: location.lat, lng: location.lng });
      setZoom(DEFAULT_ZOOM);
    }
  }, [location]);

  const title = location?.label?.trim() || "Lokasi dibagikan";
  const coordsText = location
    ? `${location.lat.toFixed(6)}, ${location.lng.toFixed(6)}`
    : "";
  const addressText = location?.address?.trim() || coordsText;
  const gmapsUrl = location ? buildGoogleMapsUrl(location.lat, location.lng) : "";

  const accentBg = isDark ? "#2DD4BF" : "#0E7C71";
  const accentFg = isDark ? "#061614" : "#FFFFFF";
  const controlBg = isDark ? "rgba(18,22,28,0.9)" : "rgba(255,255,255,0.94)";

  return (
    <SocialBottomSheet
      visible={Boolean(location)}
      onClose={onClose}
      title={title}
      subtitle="Pratinjau peta interaktif"
      maxHeightRatio={0.86}
    >
      {location ? (
        <View style={styles.sheetBody}>
          <View style={[styles.mapFrame, { borderColor: colors.border }]}>
            <LocationTileViewport
              lat={viewCoords.lat}
              lng={viewCoords.lng}
              zoom={zoom}
              height={280}
              interactive
              onChangeCoords={setViewCoords}
              overlayTopRight={
                <View style={styles.mapControlsCol}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Perbesar peta"
                    onPress={() => {
                      hapticTick();
                      setZoom((z) => Math.min(MAX_ZOOM, z + 1));
                    }}
                    style={[styles.mapCtrlBtn, { backgroundColor: controlBg, borderColor: colors.border }]}
                  >
                    <Plus size={16} color={colors.foreground} strokeWidth={2.3} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Perkecil peta"
                    onPress={() => {
                      hapticTick();
                      setZoom((z) => Math.max(MIN_ZOOM, z - 1));
                    }}
                    style={[styles.mapCtrlBtn, { backgroundColor: controlBg, borderColor: colors.border }]}
                  >
                    <Minus size={16} color={colors.foreground} strokeWidth={2.3} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Kembali ke titik pin"
                    onPress={() => {
                      hapticTick();
                      setViewCoords({ lat: location.lat, lng: location.lng });
                      setZoom(DEFAULT_ZOOM);
                    }}
                    style={[styles.mapCtrlBtn, { backgroundColor: controlBg, borderColor: colors.border }]}
                  >
                    <Crosshair size={16} color={accentBg} strokeWidth={2.2} />
                  </Pressable>
                </View>
              }
            />
          </View>

          <View
            style={[
              styles.addressCard,
              {
                backgroundColor: isDark ? "#15171D" : "#F7F8FA",
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.addressIconBox}>
              <MapPin size={17} color="#EF4444" strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[styles.addressTitle, { color: colors.foreground }]}>{title}</Text>
              <Text style={[styles.addressSub, { color: colors.mutedForeground }]}>
                {addressText}
              </Text>
              <Text style={[styles.coordsMono, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {coordsText}
              </Text>
            </View>
          </View>

          <View style={styles.viewerFooterRow}>
            <Pressable
              accessibilityRole="button"
              onPress={async () => {
                hapticTick();
                await Clipboard.setStringAsync(`${title}\n${addressText}\n${gmapsUrl}`);
                flashCheckPill("Lokasi & tautan disalin");
              }}
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  backgroundColor: isDark ? "#1A1C22" : "#F0F2F5",
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Copy size={16} color={colors.foreground} strokeWidth={2.1} />
              <Text style={[styles.secondaryBtnText, { color: colors.foreground }]}>
                Salin
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticLight();
                const safe = safeExternalHref(gmapsUrl);
                if (safe) void Linking.openURL(safe);
              }}
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: accentBg, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Navigation size={16} color={accentFg} strokeWidth={2.2} />
              <Text style={[styles.primaryBtnText, { color: accentFg }]}>
                Buka di Google Maps
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </SocialBottomSheet>
  );
}

/**
 * Sheet pemilih lokasi gaya WhatsApp:
 * cari alamat/tempel link Google Maps, geser peta untuk atur pin, tombol GPS,
 * reverse-geocoding otomatis, catatan label opsional, lalu kirim ke obrolan.
 */
export function ChatLocationPickerSheet({
  visible,
  onClose,
  onSendLocation,
  sending = false,
}: {
  visible: boolean;
  onClose: () => void;
  onSendLocation: (attachment: Extract<ChatAttachmentDTO, { kind: "location" }>) => void;
  sending?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const [coords, setCoords] = useState(FALLBACK_CENTER);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeocodeSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [reversing, setReversing] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [resolvedLabel, setResolvedLabel] = useState("Monas, Jakarta Pusat");
  const [resolvedAddress, setResolvedAddress] = useState("Gambir, Jakarta Pusat, DKI Jakarta");
  const [customLabel, setCustomLabel] = useState("");

  const reverseSeqRef = useRef(0);

  const runReverseGeocode = useCallback(async (lat: number, lng: number) => {
    const seq = ++reverseSeqRef.current;
    setReversing(true);
    try {
      const res = await apiRequest<{ label: string; address: string }>(
        `/v1/chats/location/reverse?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}`,
      );
      if (seq !== reverseSeqRef.current) return;
      setResolvedLabel(res.data.label || "Lokasi terpilih");
      setResolvedAddress(res.data.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    } catch {
      if (seq !== reverseSeqRef.current) return;
      setResolvedLabel("Lokasi terpilih");
      setResolvedAddress(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    } finally {
      if (seq === reverseSeqRef.current) setReversing(false);
    }
  }, []);

  const handleUseCurrentLocation = useCallback(() => {
    hapticTick();
    const nav = globalThis.navigator as
      | {
          geolocation?: {
            getCurrentPosition: (
              ok: (pos: { coords: { latitude: number; longitude: number } }) => void,
              err: () => void,
              opts?: { enableHighAccuracy?: boolean; timeout?: number },
            ) => void;
          };
        }
      | undefined;

    if (!nav?.geolocation?.getCurrentPosition) {
      flashCheckPill("Geser peta atau tempel link Google Maps");
      return;
    }

    setLocatingGps(true);
    nav.geolocation.getCurrentPosition(
      (pos) => {
        const next = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setLocatingGps(false);
        setCoords(next);
        setZoom(17);
        void runReverseGeocode(next.lat, next.lng);
        flashCheckPill("Titik lokasi kamu ditemukan");
      },
      () => {
        setLocatingGps(false);
        flashCheckPill("Izin GPS ditolak. Geser peta atau cari alamat.");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }, [runReverseGeocode]);

  // Reverse-geocode otomatis (debounced) saat peta digeser
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      void runReverseGeocode(coords.lat, coords.lng);
    }, 420);
    return () => clearTimeout(timer);
  }, [visible, coords.lat, coords.lng, runReverseGeocode]);

  // Reset saat sheet dibuka kembali
  useEffect(() => {
    if (!visible) {
      setSearchResults([]);
      setQuery("");
      setCustomLabel("");
    }
  }, [visible]);

  const handleSearchPlaces = useCallback(
    async (raw: string) => {
      const clean = raw.trim();
      if (!clean) {
        setSearchResults([]);
        return;
      }

      const direct = parseCoordinateOrMapsInput(clean);
      if (direct) {
        hapticTick();
        setCoords(direct);
        setZoom(17);
        setSearchResults([]);
        void runReverseGeocode(direct.lat, direct.lng);
        flashCheckPill("Koordinat dari tautan terbaca");
        return;
      }

      if (clean.length < 2) return;
      setSearching(true);
      try {
        const res = await apiRequest<{ results: GeocodeSearchResult[] }>(
          `/v1/chats/location/search?q=${encodeURIComponent(clean)}`,
        );
        setSearchResults(res.data.results ?? []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    },
    [runReverseGeocode],
  );

  // Debounced live search saat mengetik >= 3 karakter
  useEffect(() => {
    if (!visible) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    const direct = parseCoordinateOrMapsInput(trimmed);
    if (direct) {
      setCoords(direct);
      setZoom(17);
      setSearchResults([]);
      return;
    }
    if (trimmed.length < 3) return;
    const timer = setTimeout(() => {
      void handleSearchPlaces(trimmed);
    }, 480);
    return () => clearTimeout(timer);
  }, [visible, query, handleSearchPlaces]);

  const handleSubmitLocation = useCallback(() => {
    if (sending) return;
    hapticLight();
    const label = (customLabel.trim() || resolvedLabel.trim() || "Lokasi terpilih").slice(0, 120);
    const address = (
      resolvedAddress.trim() || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
    ).slice(0, 260);
    onSendLocation({
      kind: "location",
      lat: coords.lat,
      lng: coords.lng,
      label,
      address,
    });
  }, [sending, customLabel, resolvedLabel, resolvedAddress, coords.lat, coords.lng, onSendLocation]);

  const accentBg = isDark ? "#2DD4BF" : "#0E7C71";
  const accentFg = isDark ? "#061614" : "#FFFFFF";
  const controlBg = isDark ? "rgba(18,22,28,0.9)" : "rgba(255,255,255,0.95)";
  const inputBg = isDark ? "#171920" : "#F2F4F7";

  return (
    <SocialBottomSheet
      visible={visible}
      onClose={onClose}
      title="Bagikan Lokasi"
      subtitle="Geser peta, cari alamat, atau tempel tautan Google Maps"
      maxHeightRatio={0.92}
      keyboardAware
    >
      <View style={styles.sheetBody}>
        {/* Kotak Pencarian Alamat / Paste Link Google Maps */}
        <View style={[styles.searchBox, { backgroundColor: inputBg, borderColor: colors.border }]}>
          <Search size={16} color={colors.mutedForeground} strokeWidth={2} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void handleSearchPlaces(query)}
            returnKeyType="search"
            placeholder="Cari tempat atau tempel link Google Maps..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {searching ? (
            <ActivityIndicator size="small" color={accentBg} />
          ) : query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bersihkan pencarian"
              onPress={() => {
                setQuery("");
                setSearchResults([]);
              }}
              hitSlop={8}
            >
              <X size={15} color={colors.mutedForeground} strokeWidth={2.2} />
            </Pressable>
          ) : null}
        </View>

        {/* Hasil Saran Alamat */}
        {searchResults.length > 0 ? (
          <View
            style={[
              styles.resultsTray,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <ScrollView style={{ maxHeight: 168 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {searchResults.map((item, idx) => (
                <Pressable
                  key={`${item.lat}-${item.lng}-${idx}`}
                  onPress={() => {
                    hapticTick();
                    setCoords({ lat: item.lat, lng: item.lng });
                    setZoom(17);
                    setResolvedLabel(item.label);
                    setResolvedAddress(item.address);
                    setSearchResults([]);
                    setQuery("");
                  }}
                  style={({ pressed }) => [
                    styles.resultRow,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.surfaceSelected },
                  ]}
                >
                  <MapPin size={15} color="#EF4444" strokeWidth={2.1} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.resultTitle, { color: colors.foreground }]} numberOfLines={1}>
                      {item.label}
                    </Text>
                    <Text style={[styles.resultAddr, { color: colors.mutedForeground }]} numberOfLines={1}>
                      {item.address}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Viewport Peta Interaktif */}
        <View style={[styles.mapFrame, { borderColor: colors.border }]}>
          <LocationTileViewport
            lat={coords.lat}
            lng={coords.lng}
            zoom={zoom}
            height={232}
            interactive
            onChangeCoords={setCoords}
            overlayTopLeft={
              <View style={styles.hintPill}>
                <Text style={styles.hintPillText}>Geser peta untuk atur pin</Text>
              </View>
            }
            overlayTopRight={
              <View style={styles.mapControlsCol}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Perbesar peta"
                  onPress={() => {
                    hapticTick();
                    setZoom((z) => Math.min(MAX_ZOOM, z + 1));
                  }}
                  style={[styles.mapCtrlBtn, { backgroundColor: controlBg, borderColor: colors.border }]}
                >
                  <Plus size={16} color={colors.foreground} strokeWidth={2.3} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Perkecil peta"
                  onPress={() => {
                    hapticTick();
                    setZoom((z) => Math.max(MIN_ZOOM, z - 1));
                  }}
                  style={[styles.mapCtrlBtn, { backgroundColor: controlBg, borderColor: colors.border }]}
                >
                  <Minus size={16} color={colors.foreground} strokeWidth={2.3} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Gunakan lokasi saya saat ini"
                  disabled={locatingGps}
                  onPress={handleUseCurrentLocation}
                  style={[styles.mapCtrlBtn, { backgroundColor: controlBg, borderColor: colors.border }]}
                >
                  {locatingGps ? (
                    <ActivityIndicator size="small" color={accentBg} />
                  ) : (
                    <Crosshair size={16} color={accentBg} strokeWidth={2.2} />
                  )}
                </Pressable>
              </View>
            }
          />
        </View>

        {/* Ringkasan Alamat Terpilih */}
        <View
          style={[
            styles.addressCard,
            {
              backgroundColor: isDark ? "#15171D" : "#F7F8FA",
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.addressIconBox}>
            <MapPin size={17} color="#EF4444" strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={[styles.addressTitle, { color: colors.foreground }]} numberOfLines={1}>
                {resolvedLabel}
              </Text>
              {reversing ? <ActivityIndicator size="small" color={accentBg} /> : null}
            </View>
            <Text style={[styles.addressSub, { color: colors.mutedForeground }]} numberOfLines={2}>
              {resolvedAddress}
            </Text>
            <Text style={[styles.coordsMono, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
              {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
            </Text>
          </View>
        </View>

        {/* Catatan Label Opsional */}
        <TextInput
          value={customLabel}
          onChangeText={setCustomLabel}
          maxLength={120}
          placeholder="Nama tempat / catatan singkat (opsional, mis. Titik temu)"
          placeholderTextColor={colors.mutedForeground}
          style={[
            styles.labelInput,
            {
              backgroundColor: inputBg,
              borderColor: colors.border,
              color: colors.foreground,
            },
          ]}
        />

        {/* CTA Kirim Lokasi */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kirim lokasi ini ke obrolan"
          disabled={sending}
          onPress={handleSubmitLocation}
          style={({ pressed }) => [
            styles.sendLocBtn,
            {
              backgroundColor: accentBg,
              opacity: sending ? 0.6 : pressed ? 0.86 : 1,
            },
          ]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={accentFg} />
          ) : (
            <SendHorizontal size={17} color={accentFg} strokeWidth={2.3} />
          )}
          <Text style={[styles.sendLocText, { color: accentFg }]}>
            {sending ? "Mengirim lokasi..." : "Kirim Lokasi Ini"}
          </Text>
        </Pressable>
      </View>
    </SocialBottomSheet>
  );
}

const styles = StyleSheet.create({
  mapViewport: {
    width: "100%",
    overflow: "hidden",
    position: "relative",
  },
  tileGrid: {
    position: "absolute",
    width: TILE_SIZE * 3,
    height: TILE_SIZE * 3,
  },
  tileRow: {
    flexDirection: "row",
  },
  tileBox: {
    width: TILE_SIZE,
    height: TILE_SIZE,
  },
  centerPinWrap: {
    position: "absolute",
    left: "50%",
    top: "50%",
    marginLeft: -15,
    marginTop: -40,
    alignItems: "center",
    zIndex: 10,
  },
  pinShadow: {
    width: 14,
    height: 4,
    borderRadius: 4,
    backgroundColor: "#000000",
    marginTop: -2,
  },
  overlayTopLeft: {
    position: "absolute",
    top: 10,
    left: 10,
    zIndex: 12,
  },
  overlayTopRight: {
    position: "absolute",
    top: 10,
    right: 10,
    zIndex: 12,
  },
  attributionBadge: {
    position: "absolute",
    bottom: 6,
    left: 6,
    backgroundColor: "rgba(15,23,42,0.56)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    zIndex: 12,
  },
  attributionText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 9,
    color: "rgba(255,255,255,0.92)",
  },
  bubbleCard: {
    width: 244,
    maxWidth: "100%",
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  previewMapChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(15,23,42,0.68)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  previewMapChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 10.5,
    color: "#FFFFFF",
  },
  bubbleCardInfo: {
    paddingHorizontal: 11,
    paddingTop: 9,
    paddingBottom: 9,
    gap: 3,
  },
  bubbleTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  bubbleCardTitle: {
    flex: 1,
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  bubbleCardAddr: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  bubbleCardActions: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bubbleActionBtn: {
    flex: 1,
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 8,
  },
  bubbleActionDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
  },
  bubbleActionText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  sheetBody: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 12,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    paddingVertical: 0,
  },
  resultsTray: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  resultTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  resultAddr: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    marginTop: 1,
  },
  mapFrame: {
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  hintPill: {
    backgroundColor: "rgba(15,23,42,0.68)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  hintPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    color: "#FFFFFF",
  },
  mapControlsCol: {
    gap: 7,
  },
  mapCtrlBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 4,
  },
  addressCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  addressIconBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: "rgba(239,68,68,0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  addressTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
    flexShrink: 1,
  },
  addressSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  coordsMono: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    marginTop: 2,
  },
  labelInput: {
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  sendLocBtn: {
    height: 48,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  sendLocText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
  },
  viewerFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  secondaryBtn: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  secondaryBtnText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  primaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
});
