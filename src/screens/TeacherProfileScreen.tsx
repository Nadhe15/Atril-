// src/screens/TeacherProfileScreen.tsx
/**
 * Perfil Institucional del Docente Verificado — ATRIL v5.0 (UX-02, UX-03, UX-06, CLN-02).
 * - Corrige `topBadgeRow` con `flexWrap: 'wrap'` + `gap` para pantallas estrechas (360px).
 * - Elimina CTAs duplicados (bandeja de mensajes ya está en BottomTabBar y Salir en el header).
 * - Filas de datos con alineación limpia a la izquierda y acceso a privacidad/borrado de datos.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import THEME, { RADII, SHADOWS } from '../constants/theme';
import TeacherReviewsSection from '../components/TeacherReviewsSection';
import AppIcon from '../components/AppIcon';
import { PerfilUsuarioAtril } from '../services/authService';
import { obtenerDocentePorId } from '../services/teacherCatalogService';
import {
  DocenteCatalogoItem,
  ResumenValoracionDocente,
} from '../types/atril.types';

export interface TeacherProfileScreenProps {
  usuario: PerfilUsuarioAtril;
  onGoToChats: () => void;
  onLogout?: () => void;
}

export default function TeacherProfileScreen({
  usuario,
}: TeacherProfileScreenProps) {
  const [fichaCatalogo, setFichaCatalogo] = useState<DocenteCatalogoItem | null>(null);
  const [resumenValoracion, setResumenValoracion] =
    useState<ResumenValoracionDocente | null>(null);

  useEffect(() => {
    let montado = true;
    (async () => {
      try {
        const ficha = await obtenerDocentePorId(usuario.id);
        if (montado) setFichaCatalogo(ficha);
      } catch {
        // Si el docente aún no tiene fila en perfiles_profesores, mostrar sus datos propios
      }
    })();
    return () => {
      montado = false;
    };
  }, [usuario.id]);

  const areaPrincipal =
    usuario.area_docente || fichaCatalogo?.areaPrincipal || 'Oboe Sinfónico';
  const areasCertificadas = fichaCatalogo
    ? fichaCatalogo.areasCertificadas
    : [areaPrincipal];
  const nivelCredencial =
    fichaCatalogo?.nivel_docente || 'Docente Certificado · Aval Fundaoboe';

  return (
    <View style={styles.container}>
      <View style={styles.heroCard}>
        <View style={styles.topBadgeRow}>
          <View style={styles.verifiedBadge}>
            <AppIcon name="shield" size={13} color={THEME.gold} />
            <Text style={styles.verifiedText}>Profesor verificado · Fundaoboe</Text>
          </View>
          {resumenValoracion && resumenValoracion.totalResenas > 0 && (
            <View style={styles.ratingBadge}>
              <AppIcon name="starFilled" size={13} color={THEME.gold} />
              <Text style={styles.ratingBadgeText}>
                {resumenValoracion.promedio.toFixed(1)} ({resumenValoracion.totalResenas})
              </Text>
            </View>
          )}
        </View>

        <Text style={styles.teacherName}>{usuario.nombre_completo}</Text>
        <Text style={styles.teacherLevel}>{nivelCredencial}</Text>
        <Text style={styles.modalityBadge}>Modalidad 100 % online</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Cátedras certificadas</Text>
        <View style={styles.chipsWrap}>
          {areasCertificadas.map((a) => (
            <View key={a} style={styles.chip}>
              <Text style={styles.chipText}>{a}</Text>
            </View>
          ))}
        </View>

        <Text style={[styles.cardTitle, { marginTop: 16 }]}>Datos privados de tu cuenta</Text>
        <View style={styles.infoList}>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Correo registrado</Text>
            <Text style={styles.infoValue} selectable>
              {usuario.email}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Cédula de identidad</Text>
            <Text style={styles.infoValue} selectable>
              {usuario.cedula_identidad || 'No especificada'}
            </Text>
          </View>
          {usuario.telefono ? (
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Teléfono</Text>
              <Text style={styles.infoValue} selectable>
                {usuario.telefono}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.privacyHint}>
          Estos datos son privados y nunca se muestran a visitantes ni estudiantes.
        </Text>
      </View>

      <TeacherReviewsSection
        profesorId={usuario.id}
        nombreProfesor={usuario.nombre_completo}
        areasDisponibles={areasCertificadas}
        allowSubmit={false}
        onResumenChange={setResumenValoracion}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 16,
  },
  heroCard: {
    backgroundColor: THEME.navy,
    borderRadius: RADII.lg,
    padding: 18,
    marginBottom: 14,
    ...SHADOWS.card,
  },
  topBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.navySurface,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.sm,
  },
  verifiedText: {
    color: THEME.gold,
    fontSize: 11.5,
    fontWeight: '600',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: THEME.navySurface,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  ratingBadgeText: {
    color: THEME.surface,
    fontSize: 12,
    fontWeight: '700',
  },
  teacherName: {
    color: THEME.surface,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  teacherLevel: {
    color: THEME.surfaceSub,
    fontSize: 13.5,
  },
  modalityBadge: {
    color: THEME.gold,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
  card: {
    backgroundColor: THEME.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: THEME.borderUi,
    padding: 16,
    ...SHADOWS.card,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.textTitle,
    marginBottom: 8,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    backgroundColor: THEME.surfaceSub,
    borderWidth: 1,
    borderColor: THEME.borderUi,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: THEME.primary,
  },
  infoList: {
    gap: 10,
  },
  infoRow: {
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderSoft,
    paddingBottom: 8,
  },
  infoLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textMuted,
    marginBottom: 2,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '500',
    color: THEME.textBody,
  },
  privacyHint: {
    fontSize: 12,
    color: THEME.textMuted,
    marginTop: 10,
    lineHeight: 18,
  },
});
