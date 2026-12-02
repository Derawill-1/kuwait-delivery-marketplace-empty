import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { useRabtaPreferences } from '../lib/preferences';

type Point = { lat: number | null | undefined; lng: number | null | undefined; label: string; color?: string };
type Props = { points: Point[]; selectable?: boolean; onSelect?: (lat: number, lng: number) => void; height?: number };

export default function RabtaMap({ points, selectable = false, onSelect, height = 220 }: Props) {
  const { language, isRTL } = useRabtaPreferences();
  const valid = points.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng)) as (Point & {lat:number;lng:number})[];
  const html = useMemo(() => {
    const initial = valid.length ? [valid[0].lat, valid[0].lng] : [29.3759, 47.9774];
    const markers = JSON.stringify(valid.map(p => ({lat:p.lat,lng:p.lng,label:p.label,color:p.color || '#16834a'})));
    return `<!doctype html><html dir="${isRTL?'rtl':'ltr'}"><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;margin:0;background:#eef3ef}.leaflet-control-attribution{font-size:9px}.leaflet-popup-content{direction:${isRTL?'rtl':'ltr'};text-align:${isRTL?'right':'left'}}</style></head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
const map=L.map('map',{zoomControl:true}).setView(${JSON.stringify(initial)},13);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
const markers=${markers}; const bounds=[];
markers.forEach((p,i)=>{const m=L.marker([p.lat,p.lng]).addTo(map).bindPopup(p.label);bounds.push([p.lat,p.lng]);});
if(bounds.length>1) map.fitBounds(bounds,{padding:[30,30]});
${selectable ? "map.on('click',e=>{const p=e.latlng;window.ReactNativeWebView.postMessage(JSON.stringify({type:'select',lat:p.lat,lng:p.lng}));L.marker([p.lat,p.lng]).addTo(map).bindPopup(" + JSON.stringify(language==='ar'?'موقع الاستلام المحدد':'Selected pickup location') + ").openPopup();});" : ""}
</script></body></html>`;
  }, [valid, selectable, language, isRTL]);
  if (!valid.length && !selectable) return <View style={[styles.empty,{height,direction:isRTL?'rtl':'ltr'}]}><Text style={[styles.emptyText,{writingDirection:isRTL?'rtl':'ltr',textAlign:isRTL?'right':'left'}]}>{language==='ar'?'لم يتم تحديد موقع الخريطة لهذا التوصيل بعد.':'Map location hasn\'t been provided for this delivery yet.'}</Text></View>;
  return <View style={[styles.frame,{height}]}><WebView originWhitelist={['*']} source={{html}} javaScriptEnabled domStorageEnabled scrollEnabled={false} onMessage={e=>{try{const d=JSON.parse(e.nativeEvent.data);if(d.type==='select'&&Number.isFinite(d.lat)&&Number.isFinite(d.lng))onSelect?.(d.lat,d.lng);}catch{}}} /></View>;
}
const styles=StyleSheet.create({frame:{width:'100%',overflow:'hidden',borderRadius:12,backgroundColor:'#eef3ef'},empty:{width:'100%',borderRadius:12,backgroundColor:'#eef3ef',alignItems:'center',justifyContent:'center',padding:16},emptyText:{color:'#59665f',textAlign:'center',fontSize:12}});
