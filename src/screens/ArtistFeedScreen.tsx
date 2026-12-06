// src/screens/ArtistFeedScreen.tsx
/**
 * Muro Artístico del Estudiante (Explorar / Siguiendo) — ATRIL v5.0.
 * Vitrina institucional estilo feed editorial donde únicamente publican profesores
 * verificados por Fundaoboe (biografía, trayectoria y muestras de audio/video).
 * Cumplimiento LOPNNA: sin comentarios públicos abiertos ni mensajería entre alumnos.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import THEME, { LAYOUT, RADII, SHADOWS } from '../constants/theme';
import { DocenteCatalogoItem } from '../types/atril.types';
import {
  AREAS_CATEDRAS_OFICIALES,
  obtenerCatalogoDocentes,
} from '../services/teacherCatalogService';
import ArtistMediaWall from '../components/ArtistMediaWall';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import SkeletonCardList from '../components/SkeletonLoader';

export interface ArtistFeedScreenProps {
  followedTeacherIds: string[];
  togglingTeacherId?: string | null;
  currentUserId?: string;
  viewerRole?: 'estudiante' | 'docente';
  onToggleFollow: (profesorId: string) => void | Promise<void>;
  onSelectTeacher?: (docente: DocenteCatalogoItem) => void;
  onEditOwnWall?: () => void;
}

type ModoMuro = 'explorar' | 'siguiendo';

function obtenerIniciales(nombre: string): string {
  const limpio = nombre.replace(/^(Prof\.?|Mtro\.?)\s*/i, '').trim();
  const partes = limpio.split(/\s+/);
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0] ?? ''}${partes[1][0] ?? ''}`.toUpperCase();
}

export default function ArtistFeedScreen({
  followedTeacherIds,
  togglingTeacherId,
  currentUserId,
  viewerRole = 'estudiante',
  onToggleFollow,
  onSelectTeacher,
  onEditOwnWall,
}: ArtistFeedScreenProps) {
  const [modo, setModo] = useState<ModoMuro>('explorar');
  const [catedraFiltro, setCatedraFiltro] = useState<string>('Todas');
  const [docentes, setDocentes] = useState<DocenteCatalogoItem[]>([]);
  const [cargando, setCargando] = useState<boolean>(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const cargarMuro = async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const lista = await obtenerCatalogoDocentes({ limit: 50 });
      // Priorizar artistas que ya tienen muestras multimedia o trayectoria publicada
      const ordenados = [...lista].sort((a, b) => {
        const scoreA = (a.muestrasMultimedia?.length || 0) * 10 + (a.trayectoria ? 2 : 0);
        const scoreB = (b.muestrasMultimedia?.length || 0) * 10 + (b.trayectoria ? 2 : 0);
        return scoreB - scoreA;
      });
      setDocentes(ordenados);
    } catch (err) {
      setErrorCarga(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el Muro Artístico. Intenta de nuevo.'
      );
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarMuro();
  }, []);

  const followedSet = useMemo(() => new Set(followedTeacherIds), [followedTeacherIds]);

  const artistasVisibles = useMemo(() => {
    return docentes.filter((d) => {
      if (modo === 'siguiendo' && !followedSet.has(d.profesor_id)) {
        return false;
      }
      if (catedraFiltro !== 'Todas') {
        const matchArea =
          d.areaPrincipal === catedraFiltro ||
          d.areasCertificadas.includes(catedraFiltro);
        if (!matchArea) return false;
      }
      return true;
    });
  }, [docentes, modo, followedSet, catedraFiltro]);

  return (
    <View style={styles.container}>
      {/* Encabezado limpio del Muro */}
      <View style={styles.headerCard}>
        <View style={styles.headerTop}>
          <View style={styles.headerBadge}>
            <AppIcon name="compass" size={14} color={THEME.gold} />
            <Text style={styles.headerBadgeText}>Vitrina artística · Fundaoboe</Text>
          </View>
        </View>
        <Text style={styles.headerTitle}>Muro de Artistas</Text>
        <Text style={styles.headerSub}>
          Descubre muestras de audio, video y trayectoria de los maestros acreditados 100 % online.
        </Text>

        {/* Selector Explorar / Siguiendo */}
        <View style={styles.segmentWrap} accessibilityRole="tablist">
          <TouchableOpacity
            style={[styles.segmentBtn, modo === 'explorar' && styles.segmentBtnActive]}
            onPress={() => setModo('explorar')}
            accessibilityRole="tab"
            accessibilityState={{ selected: modo === 'explorar' }}
          >
            <AppIcon
              name="compass"
              size={14}
              color={modo === 'explorar' ? THEME.surface : THEME.surfaceSub}
            />
            <Text
              style={[
                styles.segmentText,
                modo === 'explorar' && styles.segmentTextActive,
              ]}
            >
              Explorar
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segmentBtn, modo === 'siguiendo' && styles.segmentBtnActive]}
            onPress={() => setModo('siguiendo')}
            accessibilityRole="tab"
            accessibilityState={{ selected: modo === 'siguiendo' }}
          >
            <AppIcon
              name={modo === 'siguiendo' ? 'heartFilled' : 'heart'}
              size={14}
              color={modo === 'siguiendo' ? THEME.surface : THEME.surfaceSub}
            />
            <Text
              style={[
                styles.segmentText,
                modo === 'siguiendo' && styles.segmentTextActive,
              ]}
            >
              Siguiendo ({followedTeacherIds.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Filtro rápido por cátedra */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {['Todas', ...AREAS_CATEDRAS_OFICIALES].map((area) => {
          const active = catedraFiltro === area;
          return (
            <TouchableOpacity
              key={area}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setCatedraFiltro(area)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text
                style={[styles.filterChipText, active && styles.filterChipTextActive]}
              >
                {area}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {cargando ? (
        <SkeletonCardList count={3} />
      ) : errorCarga ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>No pudimos cargar el muro</Text>
          <Text style={styles.stateBody}>{errorCarga}</Text>
          <AppButton
            label="Reintentar"
            variant="secondary"
            icon="refresh"
            compact
            onPress={cargarMuro}
          />
        </View>
      ) : artistasVisibles.length === 0 ? (
        <View style={styles.stateCard}>
          <AppIcon
            name={modo === 'siguiendo' ? 'heart' : 'music'}
            size={26}
            color={THEME.primary}
          />
          <Text style={styles.stateTitle}>
            {modo === 'siguiendo'
              ? 'Aún no sigues a ningún profesor'
              : 'Sin artistas en esta cátedra'}
          </Text>
          <Text style={styles.stateBody}>
            {modo === 'siguiendo'
              ? 'Explora las muestras de audio y video de nuestros maestros verificados y pulsa "Seguir" para ver sus perfiles aquí.'
              : 'Prueba cambiando el filtro de cátedra para descubrir más profesores acreditados.'}
          </Text>
          <AppButton
            label={modo === 'siguiendo' ? 'Ir a Explorar artistas' : 'Ver todas las cátedras'}
            variant="primary"
            compact
            onPress={() => {
              if (modo === 'siguiendo') {
                setModo('explorar');
              } else {
                setCatedraFiltro('Todas');
              }
            }}
          />
        </View>
      ) : (
        <View style={styles.feedList}>
          {artistasVisibles.map((docente) => {
            const esMuroPropio =
              Boolean(currentUserId) && docente.profesor_id === currentUserId;
            const seguido = followedSet.has(docente.profesor_id);
            const procesando = togglingTeacherId === docente.profesor_id;
            const totalMuestras = docente.muestrasMultimedia?.length || 0;

            return (
              <View key={docente.id} style={styles.postCard}>
                {/* Cabecera del Artista (estilo editorial limpio) */}
                <View style={styles.postHeader}>
                  <TouchableOpacity
                    style={styles.authorTap}
                    disabled={!onSelectTeacher && !(esMuroPropio && onEditOwnWall)}
                    onPress={() => {
                      if (esMuroPropio && onEditOwnWall) {
                        onEditOwnWall();
                      } else if (onSelectTeacher) {
                        onSelectTeacher(docente);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={
                      esMuroPropio
                        ? 'Editar tu muro de artista'
                        : `Ver muro completo de ${docente.nombre}`
                    }
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {obtenerIniciales(docente.nombre)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.nameRow}>
                        <Text style={styles.authorName} numberOfLines={1}>
                          {docente.nombre}
                        </Text>
                        <AppIcon name="shield" size={14} color={THEME.primary} />
                      </View>
                      <Text style={styles.authorMeta}>
                        {docente.areaPrincipal} · 100 % online
                      </Text>
                    </View>
                  </TouchableOpacity>

                  {esMuroPropio ? (
                    <View style={styles.ownBadge}>
                      <Text style={styles.ownBadgeText}>Tu muro</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[
                        styles.followBtn,
                        seguido && styles.followBtnActive,
                        procesando && styles.followBtnDisabled,
                      ]}
                      disabled={procesando}
                      onPress={() => onToggleFollow(docente.profesor_id)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        seguido
                          ? `Dejar de seguir a ${docente.nombre}`
                          : `Seguir a ${docente.nombre}`
                      }
                    >
                      <AppIcon
                        name={seguido ? 'heartFilled' : 'heart'}
                        size={14}
                        color={seguido ? THEME.surface : THEME.primary}
                      />
                      <Text
                        style={[
                          styles.followBtnText,
                          seguido && styles.followBtnTextActive,
                        ]}
                      >
                        {seguido ? 'Siguiendo' : 'Seguir'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Biografía y Cátedras */}
                <Text style={styles.postBio}>{docente.bio}</Text>

                {docente.areasCertificadas.length > 1 && (
                  <View style={styles.miniChips}>
                    {docente.areasCertificadas.map((a) => (
                      <View key={a} style={styles.miniChip}>
                        <Text style={styles.miniChipText}>{a}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {/* Muestras multimedia y trayectoria (si tiene) */}
                {(totalMuestras > 0 || Boolean(docente.trayectoria?.trim())) && (
                  <View style={styles.mediaEmbedWrap}>
                    <ArtistMediaWall
                      trayectoria={docente.trayectoria}
                      muestras={docente.muestrasMultimedia || []}
                      hideWhenEmpty
                    />
                  </View>
                )}

                {/* Pie de acción limpia */}
                <View style={styles.postFooter}>
                  <Text style={styles.footerHint}>
                    {totalMuestras > 0
                      ? `${totalMuestras} muestra${totalMuestras === 1 ? '' : 's'} publicada${totalMuestras === 1 ? '' : 's'}`
                      : docente.nivel_docente}
                  </Text>
                  {esMuroPropio && onEditOwnWall ? (
                    <AppButton
                      label="Editar mi muro"
                      variant="secondary"
                      icon="user"
                      compact
                      onPress={onEditOwnWall}
                    />
                  ) : viewerRole === 'estudiante' && onSelectTeacher ? (
                    <AppButton
                      label="Ver perfil y chat"
                      variant="secondary"
                      icon="chat"
                      compact
                      onPress={() => onSelectTeacher(docente)}
                    />
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 16,
    gap: 12,
  },
  headerCard: {
    backgroundColor: THEME.navy,
    borderRadius: RADII.lg,
    padding: 18,
    ...SHADOWS.card,
  },
  headerTop: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.navySurface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.sm,
  },
  headerBadgeText: {
    color: THEME.gold,
    fontSize: 11.5,
    fontWeight: '600',
  },
  headerTitle: {
    color: THEME.surface,
    fontSize: 20,
    fontWeight: '700',
  },
  headerSub: {
    color: THEME.surfaceSub,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
    marginBottom: 14,
  },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: THEME.navySurface,
    borderRadius: RADII.md,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: LAYOUT.minTapTarget,
    borderRadius: RADII.sm,
  },
  segmentBtnActive: {
    backgroundColor: THEME.primary,
  },
  segmentText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: THEME.surfaceSub,
  },
  segmentTextActive: {
    color: THEME.surface,
    fontWeight: '700',
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.borderUi,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  filterChipActive: {
    backgroundColor: THEME.primary,
    borderColor: THEME.primary,
  },
  filterChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: THEME.textBody,
  },
  filterChipTextActive: {
    color: THEME.surface,
  },
  stateCard: {
    backgroundColor: THEME.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: THEME.borderUi,
    padding: 20,
    alignItems: 'center',
    gap: 8,
    ...SHADOWS.card,
  },
  stateTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: THEME.textTitle,
    textAlign: 'center',
  },
  stateBody: {
    fontSize: 13.5,
    color: THEME.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 4,
  },
  feedList: {
    gap: 14,
  },
  postCard: {
    backgroundColor: THEME.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: THEME.borderUi,
    padding: 16,
    gap: 12,
    ...SHADOWS.card,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  authorTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
    backgroundColor: THEME.navy,
    borderWidth: 1.5,
    borderColor: THEME.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: THEME.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  authorName: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.textTitle,
    flexShrink: 1,
  },
  authorMeta: {
    fontSize: 12.5,
    color: THEME.primary,
    fontWeight: '500',
    marginTop: 2,
  },
  followBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: THEME.surfaceSub,
    borderWidth: 1,
    borderColor: THEME.primary,
  },
  followBtnActive: {
    backgroundColor: THEME.primary,
    borderColor: THEME.primary,
  },
  followBtnDisabled: {
    opacity: 0.6,
  },
  followBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.primary,
  },
  followBtnTextActive: {
    color: THEME.surface,
  },
  ownBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: THEME.surfaceSub,
    borderWidth: 1,
    borderColor: THEME.gold,
  },
  ownBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.navy,
  },
  postBio: {
    fontSize: 14,
    color: THEME.textBody,
    lineHeight: 20,
  },
  miniChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  miniChip: {
    backgroundColor: THEME.background,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  miniChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: THEME.textMuted,
  },
  mediaEmbedWrap: {
    marginTop: 2,
  },
  postFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.borderSoft,
    paddingTop: 10,
  },
  footerHint: {
    fontSize: 12,
    color: THEME.textMuted,
    fontWeight: '500',
    flex: 1,
  },
});
