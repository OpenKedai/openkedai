// Polyfills must load before anything that creates ids (ULIDs need crypto.getRandomValues).
import "./src/polyfills";
import "expo-router/entry";
