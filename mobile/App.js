import React, { useState } from "react";
import { SafeAreaView, View, Text, Pressable, ScrollView, StyleSheet, StatusBar } from "react-native";

const copy = {
  ru: { welcome: "ТВОЙ ПУТЬ К СИЛЕ", sub: "Фитнес и восстановление с персональным AI-тренером", start: "Начать", login: "Войти", program: "Моя программа", progress: "Прогресс", profile: "Профиль", today: "Сегодня — хороший день начать", soon: "Подключение аккаунта и синхронизация с сайтом — следующий этап." },
  en: { welcome: "YOUR PATH TO STRENGTH", sub: "Fitness and recovery with your personal AI trainer", start: "Get started", login: "Log in", program: "My program", progress: "Progress", profile: "Profile", today: "Today is a good day to start", soon: "Account connection and website sync are coming in the next stage." },
  uz: { welcome: "KUCH SARI YO‘LING", sub: "Shaxsiy AI murabbiy bilan fitnes va tiklanish", start: "Boshlash", login: "Kirish", program: "Mening dasturim", progress: "Natijalar", profile: "Profil", today: "Bugun boshlash uchun yaxshi kun", soon: "Hisob va sayt bilan sinxronlash keyingi bosqichda ulanadi." }
};

export default function App() {
  const [lang, setLang] = useState("ru");
  const [tab, setTab] = useState("home");
  const t = copy[lang];
  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={s.page}>
        <View style={s.top}>
          <View style={s.logoMark}><Text style={s.logoGlyph}>U</Text></View>
          <Text style={s.brand}>UZIN<Text style={s.brandAccent}>move</Text></Text>
          <View style={s.langs}>{["ru","en","uz"].map(x => <Pressable key={x} onPress={() => setLang(x)} style={[s.lang, lang===x && s.langOn]}><Text style={[s.langText,lang===x&&s.langTextOn]}>{x.toUpperCase()}</Text></Pressable>)}</View>
        </View>
        <View style={s.hero}>
          <Text style={s.eyebrow}>MOVE BETTER · LIVE STRONGER</Text>
          <Text style={s.heading}>{t.welcome}</Text>
          <Text style={s.sub}>{t.sub}</Text>
          <View style={s.orbit}><View style={s.orbitInner}><Text style={s.orbitU}>U</Text></View><View style={s.dot}/></View>
          <Pressable style={s.primary} onPress={() => setTab("profile")}><Text style={s.primaryText}>{t.start} ↗</Text></Pressable>
          <Pressable style={s.secondary} onPress={() => setTab("profile")}><Text style={s.secondaryText}>{t.login}</Text></Pressable>
        </View>
        <View style={s.section}>
          <Text style={s.eyebrow}>UZINMOVE</Text>
          <Text style={s.sectionTitle}>{t.today}</Text>
          <Text style={s.note}>{t.soon}</Text>
        </View>
        <View style={s.cards}>
          {[["01",t.program],["02",t.progress],["03",t.profile]].map(([n,label]) => <Pressable key={n} onPress={() => setTab(n==="01"?"program":n==="02"?"progress":"profile")} style={s.card}><Text style={s.cardNum}>{n}</Text><Text style={s.cardLabel}>{label}</Text><Text style={s.arrow}>↗</Text></Pressable>)}
        </View>
        <View style={s.footer}><Text style={s.footerText}>UZINmove · MOVE WITH PURPOSE</Text></View>
      </ScrollView>
      <View style={s.nav}>{[["home","Главная"],["program",t.program],["progress",t.progress],["profile",t.profile]].map(([id,label])=><Pressable key={id} onPress={()=>setTab(id)} style={s.navItem}><View style={[s.navDot,tab===id&&s.navDotOn]}/><Text style={[s.navText,tab===id&&s.navTextOn]}>{label}</Text></Pressable>)}</View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:{flex:1,backgroundColor:"#0b1423"},page:{paddingHorizontal:22,paddingBottom:32},
  top:{height:68,flexDirection:"row",alignItems:"center",gap:9},
  logoMark:{width:31,height:31,borderRadius:10,backgroundColor:"#c7f36b",alignItems:"center",justifyContent:"center"},
  logoGlyph:{fontSize:21,fontWeight:"900",color:"#101b2d"},brand:{fontSize:19,fontWeight:"900",letterSpacing:1,color:"#fff"},brandAccent:{color:"#c7f36b"},
  langs:{marginLeft:"auto",flexDirection:"row",gap:5},lang:{paddingVertical:7,paddingHorizontal:8,borderRadius:8,backgroundColor:"#17253a"},langOn:{backgroundColor:"#c7f36b"},langText:{fontSize:10,color:"#9eacc0",fontWeight:"800"},langTextOn:{color:"#101b2d"},
  hero:{backgroundColor:"#14243a",borderRadius:25,padding:23,paddingTop:27,overflow:"hidden",minHeight:480},
  eyebrow:{fontSize:10,fontWeight:"800",letterSpacing:2,color:"#c7f36b"},heading:{fontSize:34,lineHeight:39,fontWeight:"900",color:"#fff",marginTop:15,maxWidth:290},sub:{fontSize:14,lineHeight:21,color:"#b5c2d4",marginTop:12,maxWidth:280},
  orbit:{alignSelf:"center",marginTop:24,width:155,height:155,borderRadius:100,borderWidth:1,borderColor:"#466078",alignItems:"center",justifyContent:"center"},
  orbitInner:{width:112,height:112,borderRadius:100,backgroundColor:"#c7f36b",alignItems:"center",justifyContent:"center"},orbitU:{fontSize:74,fontWeight:"900",color:"#14243a",fontStyle:"italic"},dot:{position:"absolute",right:8,top:25,width:13,height:13,borderRadius:10,backgroundColor:"#c7f36b"},
  primary:{marginTop:24,backgroundColor:"#c7f36b",borderRadius:13,padding:16,alignItems:"center"},primaryText:{fontWeight:"900",fontSize:15,color:"#101b2d"},
  secondary:{marginTop:9,borderRadius:13,borderWidth:1,borderColor:"#52647a",padding:14,alignItems:"center"},secondaryText:{color:"#fff",fontWeight:"800"},
  section:{marginTop:31},sectionTitle:{fontSize:22,fontWeight:"800",color:"#fff",marginTop:9},note:{fontSize:13,lineHeight:20,color:"#9eacc0",marginTop:8},
  cards:{marginTop:18,gap:9},card:{backgroundColor:"#14243a",borderRadius:15,padding:17,flexDirection:"row",alignItems:"center"},cardNum:{fontSize:11,color:"#c7f36b",fontWeight:"900",width:35},cardLabel:{fontSize:14,color:"#fff",fontWeight:"700",flex:1},arrow:{fontSize:18,color:"#c7f36b"},
  footer:{paddingVertical:28,alignItems:"center"},footerText:{fontSize:9,letterSpacing:2,color:"#60738c",fontWeight:"800"},
  nav:{height:70,backgroundColor:"#101d30",borderTopWidth:1,borderTopColor:"#25364c",flexDirection:"row",justifyContent:"space-around",alignItems:"center"},navItem:{alignItems:"center",gap:6,flex:1},navDot:{width:5,height:5,borderRadius:5,backgroundColor:"#53677f"},navDotOn:{width:17,backgroundColor:"#c7f36b"},navText:{fontSize:9,color:"#8191a7",fontWeight:"700"},navTextOn:{color:"#fff"}
});