// src/components/TeacherReviewsSection.tsx
import React, { useEffect, useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import THEME from '../constants/theme';
import {
  calcularResumenValoracion,
  crearOActualizarResena,
  listarResenasDocente,
  suscribirResenasDocente,
} from '../services/reviewService';
import {
  ResenaProfesorRow,
  ResumenValoracionDocente,
} from '../types/atril.types';

export interface TeacherReviewsSectionProps {
  profesorId: string;
  areasDisponibles?: string[];
  areaPorDefecto?: string;
  /** Habilita el formulario para que un estudiante verificado califique la clase */
  allowSubmit?: boolean;
  alumnoId?: string;
  nombreAlumno?: string;
  /** Abre el formulario inmediatamente (por ejemplo, al terminar una clase) */
  initialFormOpen?: boolean;
  /** Notifica al componente padre el resumen actualizado para el encabezado del perfil */
  onSummaryChange?: (resumen: ResumenValoracionDocente) => void;
}

const ETIQUETA_ESTRELLAS: Record<number, string> = {
  1: '1 estrella — Muy deficiente',
  2: '2 estrellas — Mejorable',
  3: '3 estrellas — Buena clase',
  4: '4 estrellas — Muy buena clase',
  5: '5 estrellas — Excelente clase',
};

function formatearFechaCorta(iso: string): string {
  try {
    const fecha = new Date(iso);
    return fecha.toLocaleDateString('es-VE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function formatearEstrellas(calificacion: number): string {
  const llenas = Math.min(5, Math.max(0, Math.round(calificacion)));
  return '★'.repeat(llenas) + '☆'.repeat(5 - llenas);
}

export default function TeacherReviewsSection({
  profesorId,
  areasDisponibles = [],
  areaPorDefecto,
  allowSubmit = false,
  alumnoId,
  nombreAlumno,
  initialFormOpen = false,
  onSummaryChange,
}: TeacherReviewsSectionProps) {
  const [resenas, setResenas] = useState<ResenaProfesorRow[]>([]);
  const [cargando, setCargando] = useState<boolean>(true);
  const [formularioAbierto, setFormularioAbierto] =
    useState<boolean>(initialFormOpen);

  const [calificacion, setCalificacion] = useState<number>(5);
  const [comentario, setComentario] = useState<string>('');
  const [areaSeleccionada, setAreaSeleccionada] = useState<string>(
    areaPorDefecto || areasDisponibles[0] || 'Cátedra Musical'
  );
  const [enviando, setEnviando] = useState<boolean>(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  const cargarResenas = useCallback(async () => {
    setCargando(true);
    try {
      const lista = await listarResenasDocente(profesorId);
      setResenas(lista);
      const resumen = calcularResumenValoracion(profesorId, lista);
      if (onSummaryChange) {
        onSummaryChange(resumen);
      }

      // Si el estudiante actual ya dejó una reseña previa, precargar sus valores para editar
      if (allowSubmit && alumnoId) {
        const mia = lista.find((r) => r.alumno_id === alumnoId);
        if (mia) {
          setCalificacion(mia.calificacion);
          setComentario(mia.comentario);
          if (mia.area_catedra) {
            setAreaSeleccionada(mia.area_catedra);
          }
        }
      }
    } finally {
      setCargando(false);
    }
  }, [profesorId, allowSubmit, alumnoId, onSummaryChange]);

  useEffect(() => {
    cargarResenas();
    const unsub = suscribirResenasDocente(profesorId, () => {
      cargarResenas();
    });
    return () => {
      unsub();
    };
  }, [profesorId, cargarResenas]);

  const resumen = calcularResumenValoracion(profesorId, resenas);
  const resenaPropia =
    allowSubmit && alumnoId
      ? resenas.find((r) => r.alumno_id === alumnoId)
      : undefined;

  const handlePublicar = async () => {
    if (!alumnoId) return;
    setErrorForm(null);
    setMensajeExito(null);
    setEnviando(true);

    try {
      await crearOActualizarResena({
        profesorId,
        alumnoId,
        nombreAlumno: nombreAlumno || 'Estudiante Verificado',
        areaCatedra:
          areaSeleccionada || areaPorDefecto || areasDisponibles[0] || 'Cátedra Musical',
        calificacion,
        comentario,
      });

      await cargarResenas();
      setMensajeExito(
        resenaPropia
          ? '✓ Tu reseña fue actualizada y ya es visible en el perfil del profesor.'
          : '✓ ¡Gracias! Tu calificación y comentario ya son visibles en el perfil del profesor.'
      );
      setFormularioAbierto(false);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo publicar tu reseña en este momento.';
      setErrorForm(msg);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <View style={styles.card}>
      {/* Cabecera de Reseñas y Resumen de Estrellas */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>
            ⭐ Reseñas y Valoraciones
          </Text>
          <Text style={styles.helperText}>
            Opiniones de estudiantes verificados tras recibir clases con este profesor.
          </Text>
        </View>
      </View>

      {/* Bloque de Resumen Numérico y Distribución */}
      <View style={styles.summaryBox}>
        <View style={styles.summaryScoreCol}>
          <Text style={styles.scoreBig}>
            {resumen.totalResenas > 0 ? resumen.promedio.toFixed(1) : '—'}
          </Text>
          <Text style={styles.starsGoldRow}>
            {formatearEstrellas(resumen.promedio)}
          </Text>
          <Text style={styles.totalCountText}>
            {resumen.totalResenas === 0
              ? 'Sin valoraciones aún'
              : resumen.totalResenas === 1
              ? '1 reseña verificada'
              : `${resumen.totalResenas} reseñas verificadas`}
          </Text>
        </View>

        <View style={styles.barsCol}>
          {([5, 4, 3, 2, 1] as const).map((estrella) => {
            const count = resumen.distribucion[estrella];
            const pct =
              resumen.totalResenas > 0
                ? Math.round((count / resumen.totalResenas) * 100)
                : 0;
            return (
              <View key={estrella} style={styles.barRow}>
                <Text style={styles.barLabel}>{estrella} ★</Text>
                <View style={styles.barTrack}>
                  <View
                    style={[styles.barFill, { width: `${pct}%` }]}
                  />
                </View>
                <Text style={styles.barCount}>{count}</Text>
              </View>
            );
          })}
        </View>
      </View>

      {mensajeExito && (
        <View
          style={styles.successBanner}
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <Text style={styles.successBannerText}>{mensajeExito}</Text>
        </View>
      )}

      {/* Botón / Formulario para Calificar (solo estudiantes verificados) */}
      {allowSubmit && alumnoId && (
        <View style={styles.formSection}>
          {!formularioAbierto ? (
            <TouchableOpacity
              style={styles.openFormBtn}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={
                resenaPropia
                  ? 'Editar mi calificación y comentario de la clase'
                  : 'Calificar clase de 1 a 5 estrellas y dejar comentario'
              }
              onPress={() => {
                setErrorForm(null);
                setMensajeExito(null);
                setFormularioAbierto(true);
              }}
            >
              <Text style={styles.openFormBtnText}>
                {resenaPropia
                  ? '✏️ Editar mi Calificación y Comentario'
                  : '⭐ Calificar Clase y Dejar Comentario'}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.formCard}>
              <View style={styles.formHeaderRow}>
                <Text style={styles.formTitle}>
                  {resenaPropia
                    ? 'Actualiza tu valoración de la clase'
                    : '¿Cómo fue tu clase? Califica de 1 a 5 estrellas'}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setFormularioAbierto(false);
                    setErrorForm(null);
                  }}
                >
                  <Text style={styles.cancelLinkText}>Cancelar</Text>
                </TouchableOpacity>
              </View>

              {/* Selector Interactivo de 1 a 5 Estrellas */}
              <View style={styles.starsPickerRow}>
                {[1, 2, 3, 4, 5].map((valor) => {
                  const seleccionada = valor <= calificacion;
                  return (
                    <TouchableOpacity
                      key={valor}
                      style={[
                        styles.starBtn,
                        seleccionada && styles.starBtnActive,
                      ]}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Calificar con ${valor} ${
                        valor === 1 ? 'estrella' : 'estrellas'
                      }`}
                      accessibilityState={{ selected: valor === calificacion }}
                      onPress={() => setCalificacion(valor)}
                    >
                      <Text
                        style={[
                          styles.starBtnText,
                          seleccionada && styles.starBtnTextActive,
                        ]}
                      >
                        ★
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.starMeaningText}>
                {ETIQUETA_ESTRELLAS[calificacion]}
              </Text>

              {/* Selector de cátedra si el docente imparte varias */}
              {areasDisponibles.length > 1 && (
                <View style={styles.areaSelectorBlock}>
                  <Text style={styles.fieldLabel}>Cátedra cursada:</Text>
                  <View style={styles.areaChipsRow}>
                    {areasDisponibles.map((area) => {
                      const activa = area === areaSeleccionada;
                      return (
                        <TouchableOpacity
                          key={area}
                          style={[
                            styles.areaChip,
                            activa && styles.areaChipActive,
                          ]}
                          onPress={() => setAreaSeleccionada(area)}
                        >
                          <Text
                            style={[
                              styles.areaChipText,
                              activa && styles.areaChipTextActive,
                            ]}
                          >
                            {area}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Caja de Comentario */}
              <Text style={styles.fieldLabel}>
                Comentario sobre la clase (mínimo 5 caracteres):
              </Text>
              <TextInput
                style={styles.commentInput}
                placeholder="Ej. Excelente técnica y paciencia, me ayudó muchísimo con la embocadura y el ritmo..."
                placeholderTextColor={THEME.borderSoft}
                value={comentario}
                onChangeText={setComentario}
                multiline
                maxLength={500}
                accessibilityLabel="Comentario sobre la clase recibida"
              />
              <Text style={styles.charCountText}>
                {comentario.trim().length} / 500 caracteres
              </Text>

              {errorForm && (
                <View style={styles.errorBanner}>
                  <Text style={styles.errorBannerText}>⚠ {errorForm}</Text>
                </View>
              )}

              <TouchableOpacity
                disabled={enviando}
                style={[
                  styles.submitReviewBtn,
                  enviando && styles.submitReviewBtnDisabled,
                ]}
                activeOpacity={0.85}
                onPress={handlePublicar}
              >
                {enviando ? (
                  <ActivityIndicator size="small" color={THEME.navy} />
                ) : (
                  <Text style={styles.submitReviewBtnText}>
                    {resenaPropia
                      ? '✓ Guardar Cambios en Reseña'
                      : '★ Publicar Reseña en el Perfil'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {/* Listado de Reseñas Publicadas */}
      {cargando ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={THEME.primary} />
          <Text style={styles.loadingText}>Cargando reseñas...</Text>
        </View>
      ) : resenas.length === 0 ? (
        <View style={styles.emptyReviewsBox}>
          <Text style={styles.emptyReviewsTitle}>
            Aún no hay reseñas para este profesor
          </Text>
          <Text style={styles.emptyReviewsSub}>
            {allowSubmit
              ? 'Al terminar tu clase, comparte tu valoración de 1 a 5 estrellas y un comentario para ayudar a otros estudiantes.'
              : 'Cuando tus estudiantes verificados califiquen sus clases, sus valoraciones y comentarios aparecerán aquí.'}
          </Text>
        </View>
      ) : (
        <View style={styles.reviewsList}>
          {resenas.map((item) => {
            const esPropia = allowSubmit && alumnoId === item.alumno_id;
            return (
              <View
                key={item.id}
                style={[
                  styles.reviewItemCard,
                  esPropia && styles.reviewItemOwn,
                ]}
              >
                <View style={styles.reviewItemHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.reviewerName}>
                      🎓 {item.nombre_alumno}
                      {esPropia ? ' (Tú)' : ''}
                    </Text>
                    <Text style={styles.reviewMeta}>
                      🎼 {item.area_catedra} • {formatearFechaCorta(item.created_at)}
                    </Text>
                  </View>

                  <View style={styles.ratingPill}>
                    <Text style={styles.ratingPillText}>
                      {formatearEstrellas(item.calificacion)} {item.calificacion}.0
                    </Text>
                  </View>
                </View>

                <Text style={styles.reviewCommentText}>{item.comentario}</Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.surface,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1.5,
    borderColor: THEME.borderUi,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitle: {
    color: THEME.textTitle,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 4,
  },
  helperText: {
    color: THEME.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
  summaryBox: {
    flexDirection: 'row',
    backgroundColor: THEME.navy,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    gap: 14,
    alignItems: 'center',
  },
  summaryScoreCol: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 100,
    paddingRight: 10,
    borderRightWidth: 1,
    borderRightColor: THEME.borderUi,
  },
  scoreBig: {
    color: THEME.surface,
    fontSize: 28,
    fontWeight: '900',
  },
  starsGoldRow: {
    color: THEME.gold,
    fontSize: 15,
    letterSpacing: 1,
    marginVertical: 2,
  },
  totalCountText: {
    color: THEME.surfaceSub,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  barsCol: {
    flex: 1,
    gap: 4,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  barLabel: {
    color: THEME.gold,
    fontSize: 11,
    fontWeight: '800',
    width: 26,
  },
  barTrack: {
    flex: 1,
    height: 7,
    backgroundColor: THEME.primaryHover,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: THEME.gold,
    borderRadius: 4,
  },
  barCount: {
    color: THEME.surfaceSub,
    fontSize: 11,
    fontWeight: '800',
    width: 20,
    textAlign: 'right',
  },
  successBanner: {
    backgroundColor: THEME.successTint,
    borderWidth: 1.5,
    borderColor: THEME.success,
    borderRadius: 10,
    padding: 11,
    marginBottom: 12,
  },
  successBannerText: {
    color: THEME.successText,
    fontSize: 12.5,
    fontWeight: '800',
  },
  formSection: {
    marginBottom: 14,
  },
  openFormBtn: {
    backgroundColor: THEME.gold,
    borderWidth: 1.5,
    borderColor: THEME.navy,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openFormBtnText: {
    color: THEME.navy,
    fontSize: 13.5,
    fontWeight: '900',
  },
  formCard: {
    backgroundColor: THEME.background,
    borderWidth: 1.5,
    borderColor: THEME.primary,
    borderRadius: 14,
    padding: 14,
  },
  formHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  formTitle: {
    color: THEME.textTitle,
    fontSize: 14,
    fontWeight: '900',
    flex: 1,
  },
  cancelLinkText: {
    color: THEME.danger,
    fontSize: 12,
    fontWeight: '800',
  },
  starsPickerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 6,
  },
  starBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starBtnActive: {
    backgroundColor: THEME.navy,
    borderColor: THEME.gold,
  },
  starBtnText: {
    fontSize: 22,
    color: THEME.borderSoft,
  },
  starBtnTextActive: {
    color: THEME.gold,
  },
  starMeaningText: {
    color: THEME.primary,
    fontSize: 12.5,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 12,
  },
  areaSelectorBlock: {
    marginBottom: 12,
  },
  fieldLabel: {
    color: THEME.textTitle,
    fontSize: 12.5,
    fontWeight: '800',
    marginBottom: 6,
  },
  areaChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  areaChip: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  areaChipActive: {
    backgroundColor: THEME.primary,
    borderColor: THEME.primary,
  },
  areaChipText: {
    color: THEME.textBody,
    fontSize: 11.5,
    fontWeight: '800',
  },
  areaChipTextActive: {
    color: THEME.surface,
  },
  commentInput: {
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.borderUi,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: THEME.textTitle,
    fontSize: 13,
    minHeight: 84,
    textAlignVertical: 'top',
  },
  charCountText: {
    color: THEME.textMuted,
    fontSize: 11,
    textAlign: 'right',
    marginTop: 4,
    marginBottom: 10,
  },
  errorBanner: {
    backgroundColor: THEME.dangerTint,
    borderWidth: 1.5,
    borderColor: THEME.danger,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorBannerText: {
    color: THEME.dangerText,
    fontSize: 12,
    fontWeight: '800',
  },
  submitReviewBtn: {
    backgroundColor: THEME.gold,
    borderWidth: 1.5,
    borderColor: THEME.navy,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitReviewBtnDisabled: {
    opacity: 0.55,
  },
  submitReviewBtnText: {
    color: THEME.navy,
    fontSize: 13.5,
    fontWeight: '900',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
  },
  loadingText: {
    color: THEME.textMuted,
    fontSize: 12.5,
  },
  emptyReviewsBox: {
    backgroundColor: THEME.background,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    alignItems: 'center',
  },
  emptyReviewsTitle: {
    color: THEME.textTitle,
    fontSize: 13.5,
    fontWeight: '900',
    marginBottom: 4,
    textAlign: 'center',
  },
  emptyReviewsSub: {
    color: THEME.textMuted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  reviewsList: {
    gap: 10,
  },
  reviewItemCard: {
    backgroundColor: THEME.background,
    borderRadius: 12,
    padding: 13,
    borderWidth: 1.2,
    borderColor: THEME.borderSoft,
  },
  reviewItemOwn: {
    backgroundColor: THEME.surfaceSub,
    borderColor: THEME.primary,
  },
  reviewItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
  },
  reviewerName: {
    color: THEME.textTitle,
    fontSize: 13.5,
    fontWeight: '900',
  },
  reviewMeta: {
    color: THEME.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
  },
  ratingPill: {
    backgroundColor: THEME.navy,
    borderWidth: 1,
    borderColor: THEME.gold,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  ratingPillText: {
    color: THEME.gold,
    fontSize: 11,
    fontWeight: '900',
  },
  reviewCommentText: {
    color: THEME.textBody,
    fontSize: 13,
    lineHeight: 19,
  },
});
