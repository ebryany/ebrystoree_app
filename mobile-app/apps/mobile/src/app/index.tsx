import React from "react";
import { Redirect } from "expo-router";

/**
 * Rute masuk `/` membuka Beranda Publik Ebrystore (`/home`) tanpa bottom tab bar,
 * persis seperti `app.ebrystore.my.id/` di viewport mobile.
 */
export default function EntryScreen() {
  return <Redirect href={"/home" as never} />;
}
