// src/components/LegalModal.tsx
/**
 * Modal de Términos de Uso, Política de Privacidad, LOPNNA y Eliminación de Datos (CLN-02 — Videos v08 y v26).
 */
import React from 'react';
import { Linking, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import THEME, { RADII, SHADOWS } from '../constants/theme';
import { AVISO_LEGAL_LOPNNA_MENORES } from '../constants/lopnna';
import AppButton from './AppButton';

export type LegalTab = 'privacidad' | 'terminos' | 'borrado';

export interface LegalModalProps {
  visible: boolean;
  initialSection?: LegalTab;
  onClose: () => void;
}

export default function LegalModal({
  visible,
  initialSection = 'privacidad',
  onClose,
}: LegalModalProps) {
  const titulo =
    initialSection === 'terminos'
      ? 'Términos de Uso — ATRIL (Fundaoboe)'
      : initialSection === 'borrado'
      ? 'Eliminación de Cuenta y Datos Personales'
      : 'Política de Privacidad y Protección de Menores';

  const abrirCorreoBorrado = () => {
    const mailto =
      'mailto:acreditacion@fundaoboe.org.ve?subject=Solicitud%20de%20eliminaci%C3%B3n%20de%20datos%20ATRIL';
    Linking.openURL(mailto).catch(() => {});
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title}>{titulo}</Text>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator>
            {initialSection === 'privacidad' && (
              <View style={styles.section}>
                <Text style={styles.heading}>1. Datos mínimos recopilados</Text>
                <Text style={styles.body}>
                  ATRIL v5.0 recopila únicamente los datos necesarios para la acreditación
                  institucional ante Fundaoboe (nombre, correo, documento de identidad, teléfono y,
                  para menores de 18 años, datos del representante legal).
                </Text>

                <Text style={styles.heading}>2. Privacidad y aislamiento (RLS)</Text>
                <Text style={styles.body}>
                  Tu correo, cédula y teléfono nunca son visibles en el directorio público ni en el
                  perfil de profesores. Las conversaciones internas están protegidas por políticas
                  Row Level Security (RLS) en PostgreSQL.
                </Text>

                <Text style={styles.heading}>3. Protección de menores (LOPNNA)</Text>
                <Text style={styles.body}>{AVISO_LEGAL_LOPNNA_MENORES}</Text>
                <Text style={styles.body}>
                  Los menores nunca tienen perfil público y sus nombres completos se enmascaran en
                  cualquier valoración pública.
                </Text>
              </View>
            )}

            {initialSection === 'terminos' && (
              <View style={styles.section}>
                <Text style={styles.heading}>1. Alcance 100 % online</Text>
                <Text style={styles.body}>
                  ATRIL v5.0 es una plataforma institucional de formación musical 100 % online
                  operada por Fundaoboe (Fundación Venezolana del Oboe). No procesa pagos ni
                  billeteras digitales dentro de la aplicación.
                </Text>

                <Text style={styles.heading}>2. Verificación institucional obligatoria</Text>
                <Text style={styles.body}>
                  Todos los usuarios pasan por verificación mediante acreditacion@fundaoboe.org.ve.
                  El filtro de docentes incluye revisión de trayectoria y entrevista institucional.
                  Fundaoboe puede suspender cuentas que incumplan las normas académicas o de
                  resguardo infantil.
                </Text>

                <Text style={styles.heading}>3. Reseñas y uso responsable</Text>
                <Text style={styles.body}>
                  Solo estudiantes verificados pueden publicar valoraciones verídicas sobre sus
                  clases. El responsable de soporte institucional es acreditacion@fundaoboe.org.ve.
                </Text>
              </View>
            )}

            {initialSection === 'borrado' && (
              <View style={styles.section}>
                <Text style={styles.heading}>Derecho a borrar tus datos</Text>
                <Text style={styles.body}>
                  Puedes solicitar en cualquier momento la eliminación definitiva de tu cuenta, tu
                  perfil, historial de mensajes y datos del representante legal enviando un correo
                  desde tu dirección registrada a:
                </Text>
                <Text style={styles.highlight} selectable>
                  acreditacion@fundaoboe.org.ve
                </Text>
                <Text style={styles.body}>
                  Indica el asunto «Solicitud de eliminación de datos ATRIL». El comité de Fundaoboe
                  procesará la baja y confirmación de borrado de forma directa en Supabase.
                </Text>
                <AppButton
                  label="Enviar solicitud por correo"
                  variant="secondary"
                  icon="mail"
                  onPress={abrirCorreoBorrado}
                  style={{ marginTop: 8 }}
                />
              </View>
            )}
          </ScrollView>

          <AppButton label="Entendido" variant="primary" fullWidth onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 25, 47, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '82%',
    backgroundColor: THEME.surface,
    borderRadius: RADII.lg,
    padding: 20,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    ...SHADOWS.card,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: THEME.textTitle,
    marginBottom: 12,
  },
  scroll: {
    marginBottom: 16,
  },
  section: {
    gap: 8,
  },
  heading: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.primary,
    marginTop: 6,
  },
  body: {
    fontSize: 13.5,
    color: THEME.textBody,
    lineHeight: 20,
  },
  highlight: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.navy,
    backgroundColor: THEME.surfaceSub,
    padding: 10,
    borderRadius: RADII.sm,
  },
});
