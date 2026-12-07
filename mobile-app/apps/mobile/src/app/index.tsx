import React from "react";
import { ActivityIndicator, View } from "react-native";
import { Redirect } from "expo-router";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";

export default function EntryRedirect() {
  const { colors } = useTheme();
  const initialized = useSessionStore((s) => s.initialized);
  const userId = useSessionStore((s) => s.userId);

  if (!initialized) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  return <Redirect href={userId ? "/(buyer)" : "/(auth)/login"} />;
}
