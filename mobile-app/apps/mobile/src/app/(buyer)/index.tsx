import React from "react";
import { Redirect } from "expo-router";

/**
 * Ruang terautentikasi `/(buyer)` berpusat pada Teras (`/(buyer)/teras`),
 * persis seperti `/dashboard` di EBRYSTORE Web.
 */
export default function BuyerIndexRedirect() {
  return <Redirect href="/(buyer)/teras" />;
}
