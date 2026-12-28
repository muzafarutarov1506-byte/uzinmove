import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Linking, Platform, Pressable, SafeAreaView, StatusBar, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";

const BASE = "https://uzinmove.vercel.app";
const DASHBOARD = BASE + "/client-dashboard.html";
const tabs = [
  { id: "overview", ru: "Главная", en: "Home", uz: "Bosh sahifa", glyph: "⌂" },
  { id: "program", ru: "Программа", en: "Program", uz: "Dastur", glyph: "▤" },
  { id: "progress", ru: "Прогресс", en: "Progress", uz: "Natija", glyph: "◉" },
  { id: "profile", ru: "Профиль", en: "Profile", uz: "Profil", glyph: "○" }
];
const words = {
  ru: { loading: "Загружаем UZINmove…", retry: "Повторить", offline: "Не удалось открыть UZINmove. Проверь подключение к интернету." },
  en: { loading: "Loading UZINmove…", retry: "Try again", offline: "UZINmove could not be opened. Check your internet connection." },
  uz: { loading: "UZINmove yuklanmoqda…", retry: "Qayta urinish", offline: "UZINmove ochilmadi. Internet aloqasini tekshiring." }
};

export default function App() {
  const web = useRef(null);
  const pendingTab = useRef(null);
  const [lang, setLang] = useState("ru");
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [currentUrl, setCurrentUrl] = useState(BASE);
  const t = words[lang];

  const runTab = useCallback((id) => {
    const js = "(function(){var b=document.querySelector('[data-page=" + JSON.stringify(id) + "]');if(b){b.click();}else if(" + JSON.stringify(id) + "==='overview' && location.pathname.indexOf('client-dashboard.html')>=0){var h=document.querySelector('[data-page=overview]');if(h)h.click();}})();true;";
    web.current?.injectJavaScript(js);
  }, []);

  const goToTab = useCallback((id) => {
    setTab(id);
    if (id === "overview" && !currentUrl.includes("client-dashboard.html")) {
      pendingTab.current = null;
      web.current?.injectJavaScript("location.href=" + JSON.stringify(BASE) + ";true;");
      return;
    }
    if (currentUrl.includes("client-dashboard.html")) {
      runTab(id);
      return;
    }
    pendingTab.current = id;
    web.current?.injectJavaScript("location.href=" + JSON.stringify(DASHBOARD) + ";true;");
  }, [currentUrl, runTab]);

  const changeLanguage = useCallback((code) => {
    setLang(code);
    const script = "try{localStorage.setItem('uzinmove_language'," + JSON.stringify(code) + ");location.reload();}catch(e){location.reload();}true;";
    web.current?.injectJavaScript(script);
  }, []);

  const onLoadEnd = useCallback(() => {
    setLoading(false);
    setFailed(false);
    const target = pendingTab.current;
    if (target) {
      pendingTab.current = null;
      setTimeout(() => runTab(target), 250);
    }
  }, [runTab]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack) { web.current?.goBack(); return true; }
      if (tab !== "overview") { goToTab("overview"); return true; }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack, tab, goToTab]);

  const onNavigation = useCallback((request) => {
    const url = request.url || "";
    if (url === "about:blank" || url.startsWith("data:")) return true;

    // Keep only the exact UZINmove origin inside the WebView.
    // A startsWith(BASE) check would also trust lookalike hosts such as
    // https://uzinmove.vercel.app.attacker.example.
    try {
      if (new URL(url).origin === BASE) return true;
    } catch {
      return false;
    }

    if (/^(tel:|mailto:|https:\/\/t\.me\/|https:\/\/wa\.me\/)/i.test(url) || /^https?:\/\//i.test(url)) {
      Linking.openURL(url).catch(() => {});
      return false;
    }
    return false;
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#0b1423" />
      <View style={styles.topbar}>
        <View style={styles.brandMark}><Text style={styles.brandU}>U</Text></View>
        <Text style={styles.brand}>UZIN<Text style={styles.brandAccent}>move</Text></Text>
        <View style={styles.spacer} />
        {["ru","en","uz"].map(code => <Pressable key={code} accessibilityRole="button" accessibilityLabel={"Language " + code.toUpperCase()} onPress={() => changeLanguage(code)} style={[styles.lang,lang===code&&styles.langActive]}><Text style={[styles.langText,lang===code&&styles.langTextActive]}>{code.toUpperCase()}</Text></Pressable>)}
      </View>
      <View style={styles.webArea}>
        <WebView
          ref={web}
          source={{ uri: BASE }}
          style={styles.web}
          originWhitelist={["https://*"]}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          cacheEnabled
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures
          pullToRefreshEnabled
          onLoadStart={() => {setLoading(true);setFailed(false);}}
          onLoadEnd={onLoadEnd}
          onError={() => {setLoading(false);setFailed(true);}}
          onHttpError={(e) => { if (e.nativeEvent.statusCode >= 500) setFailed(true); }}
          onNavigationStateChange={(nav) => {setCanGoBack(nav.canGoBack);setCurrentUrl(nav.url||BASE);}}
          onShouldStartLoadWithRequest={onNavigation}
          renderLoading={() => null}
          startInLoadingState
          javaScriptCanOpenWindowsAutomatically={false}
          mixedContentMode="never"
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction
          applicationNameForUserAgent="UZINmoveApp/1.0"
        />
        {loading && <View style={styles.loading}><View style={styles.spinnerMark}><Text style={styles.spinnerU}>U</Text></View><Text style={styles.loadingText}>{t.loading}</Text></View>}
        {failed && <View style={styles.error}><Text style={styles.errorTitle}>UZINmove</Text><Text style={styles.errorText}>{t.offline}</Text><Pressable style={styles.retry} onPress={() => web.current?.reload()}><Text style={styles.retryText}>{t.retry}</Text></Pressable></View>}
      </View>
      <View style={styles.bottom}>
        {tabs.map(item => <Pressable key={item.id} accessibilityRole="button" onPress={() => goToTab(item.id)} style={styles.tab}>
          <Text style={[styles.tabGlyph,tab===item.id&&styles.tabGlyphActive]}>{item.glyph}</Text>
          <Text numberOfLines={1} style={[styles.tabText,tab===item.id&&styles.tabTextActive]}>{item[lang]}</Text>
          {tab===item.id&&<View style={styles.activeLine}/>}
        </Pressable>)}
      </View>
    </SafeAreaView>
  );
}

const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:"#0b1423"},
  topbar:{height:54,backgroundColor:"#101d30",flexDirection:"row",alignItems:"center",paddingHorizontal:15,gap:8,borderBottomWidth:1,borderBottomColor:"#25364c"},
  brandMark:{width:27,height:27,borderRadius:8,backgroundColor:"#c7f36b",alignItems:"center",justifyContent:"center"},
  brandU:{fontSize:19,fontWeight:"900",color:"#101b2d"},brand:{fontSize:17,fontWeight:"900",letterSpacing:.5,color:"#fff"},brandAccent:{color:"#c7f36b"},
  spacer:{flex:1},lang:{paddingHorizontal:7,paddingVertical:6,borderRadius:7,backgroundColor:"#1a2a40"},langActive:{backgroundColor:"#c7f36b"},langText:{fontSize:9,fontWeight:"900",color:"#aebbd0"},langTextActive:{color:"#101b2d"},
  webArea:{flex:1,backgroundColor:"#0b1423"},web:{flex:1,backgroundColor:"#0b1423"},
  loading:{...StyleSheet.absoluteFillObject,backgroundColor:"#0b1423",alignItems:"center",justifyContent:"center",gap:14},
  spinnerMark:{width:64,height:64,borderRadius:20,backgroundColor:"#c7f36b",alignItems:"center",justifyContent:"center"},spinnerU:{fontSize:45,fontWeight:"900",color:"#101b2d"},
  loadingText:{color:"#b9c6d8",fontSize:13,fontWeight:"700"},
  error:{...StyleSheet.absoluteFillObject,backgroundColor:"#0b1423",alignItems:"center",justifyContent:"center",padding:30},errorTitle:{fontSize:25,fontWeight:"900",color:"#c7f36b"},errorText:{fontSize:14,lineHeight:22,color:"#c4cfdd",textAlign:"center",marginTop:12},retry:{marginTop:20,paddingHorizontal:28,paddingVertical:13,backgroundColor:"#c7f36b",borderRadius:12},retryText:{fontWeight:"900",color:"#101b2d"},
  bottom:{height:66,backgroundColor:"#101d30",borderTopWidth:1,borderTopColor:"#25364c",flexDirection:"row",alignItems:"stretch",paddingBottom:Platform.OS==="ios"?3:0},
  tab:{flex:1,alignItems:"center",justifyContent:"center",gap:3,position:"relative"},tabGlyph:{fontSize:19,color:"#7f91a9"},tabGlyphActive:{color:"#c7f36b"},tabText:{fontSize:9,fontWeight:"700",color:"#8191a7"},tabTextActive:{color:"#fff"},activeLine:{position:"absolute",top:0,width:25,height:2,backgroundColor:"#c7f36b",borderBottomLeftRadius:2,borderBottomRightRadius:2}
});
