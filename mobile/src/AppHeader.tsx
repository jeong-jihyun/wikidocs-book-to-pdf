// 화면 맨 위 로고 줄
import React from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './ui';

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.26,
          backgroundColor: C.primary,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: '#fff', fontWeight: '900', fontSize: size * 0.56, marginTop: -size * 0.06 }}>W</Text>
      </View>
      <View
        style={{
          position: 'absolute',
          right: -size * 0.18,
          bottom: -size * 0.1,
          backgroundColor: '#f97316',
          borderRadius: 4,
          paddingHorizontal: 3,
          borderWidth: 1.5,
          borderColor: '#fff',
        }}
      >
        <Text style={{ color: '#fff', fontWeight: '900', fontSize: size * 0.24 }}>PDF</Text>
      </View>
    </View>
  );
}

export function AppHeader() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: insets.top + 10,
        paddingBottom: 10,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: C.card,
        borderBottomWidth: 1,
        borderBottomColor: C.line,
      }}
    >
      <Logo />
      <View style={{ marginLeft: 16 }}>
        <Text style={{ color: C.ink, fontWeight: '800', fontSize: 18 }}>위키독스 PDF</Text>
        <Text style={{ color: C.sub, fontSize: 12 }}>위키독스 책을 PDF 한 권으로</Text>
      </View>
    </View>
  );
}
