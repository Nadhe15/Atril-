// src/screens/ChatRoomScreen.tsx
import React, { useEffect, useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import THEME from '../constants/theme';
import { PerfilUsuarioAtril } from '../services/authService';
import {
  enviarMensaje,
  obtenerMensajes,
  suscribirMensajesConversacion,
} from '../services/chatService';
import {
  crearOActualizarResena,
  listarResenasDocente,
} from '../services/reviewService';
import { ConversacionRow, MensajeRow } from '../types/atril.types';

export interface ChatRoomScreenProps {
  conversacion: ConversacionRow;
  usuarioActual: PerfilUsuarioAtril;
  onBack: () => void;
}

const ETIQUETA_ESTRELLAS: Record<number, string> = {
  1: '1 estrella — Muy deficiente',
  2: '2 estrellas — Mejorable',
  3: '3 estrellas — Buena clase',
  4: '4 estrellas — Muy buena clase',
  5: '5 estrellas — Excelente clase',
};

function formatearHora(isoString: string): string {
  try {
    const fecha = new Date(isoString);
    return fecha.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ChatRoomScreen({
  conversacion,
  usuarioActual,
  onBack,
}: ChatRoomScreenProps) {
  const [mensajes, setMensajes] = useState<MensajeRow[]>([]);
  const [textoInput, setTextoInput] = useState<string>('');
  const [cargando, setCargando] = useState<boolean>(true);
  const [enviando, setEnviando] = useState<boolean>(false);

  // Estado para calificación y reseña post-clase (solo estudiantes verificados)
  const [mostrarCalificar, setMostrarCalificar] = useState<boolean>(false);
  const [estrellas, setEstrellas] = useState<number>(5);
  const [comentarioResena, setComentarioResena] = useState<string>('');
  const [enviandoResena, setEnviandoResena] = useState<boolean>(false);
  const [errorResena, setErrorResena] = useState<string | null>(null);
  const [exitoResena, setExitoResena] = useState<string | null>(null);
  const [yaCalifico, setYaCalifico] = useState<boolean>(false);

  const esDocente =
    usuarioActual.rol_v5 === 'docente' || usuarioActual.rol === 'docente';

  const nombreContraparte = esDocente
    ? conversacion.nombre_alumno || 'Estudiante Verificado'
    : conversacion.nombre_profesor || 'Profesor Fundaoboe';

  const cargarHistorial = useCallback(async () => {
    setCargando(true);
    try {
      const historial = await obtenerMensajes(conversacion.id);
      setMensajes(historial);
    } finally {
      setCargando(false);
    }
  }, [conversacion.id]);

  useEffect(() => {
    cargarHistorial();

    const unsubscribe = suscribirMensajesConversacion(
      conversacion.id,
      (nuevoMensaje) => {
        setMensajes((prev) => {
          if (prev.some((m) => m.id === nuevoMensaje.id)) {
            return prev;
          }
          return [...prev, nuevoMensaje];
        });
      }
    );

    return () => {
      unsubscribe();
    };
  }, [conversacion.id, cargarHistorial]);

  // Si es estudiante, verificar si ya había dejado una reseña previa a este profesor
  useEffect(() => {
    if (esDocente) return;
    let activo = true;
    (async () => {
      try {
        const resenasDocente = await listarResenasDocente(
          conversacion.profesor_id
        );
        const mia = resenasDocente.find(
          (r) => r.alumno_id === usuarioActual.id
        );
        if (activo && mia) {
          setYaCalifico(true);
          setEstrellas(mia.calificacion);
          setComentarioResena(mia.comentario);
        }
      } catch {
        // Ignorar errores de precarga
      }
    })();
    return () => {
      activo = false;
    };
  }, [esDocente, conversacion.profesor_id, usuarioActual.id]);

  const handleEnviar = async () => {
    if (!textoInput.trim() || enviando) return;
    const contenido = textoInput.trim();
    setTextoInput('');
    setEnviando(true);

    try {
      const creado = await enviarMensaje(
        conversacion.id,
        usuarioActual.id,
        contenido,
        usuarioActual.nombre_completo
      );
      setMensajes((prev) => {
        if (prev.some((m) => m.id === creado.id)) {
          return prev;
        }
        return [...prev, creado];
      });
    } finally {
      setEnviando(false);
    }
  };

  const handlePublicarResena = async () => {
    setErrorResena(null);
    setExitoResena(null);
    setEnviandoResena(true);

    try {
      await crearOActualizarResena({
        profesorId: conversacion.profesor_id,
        alumnoId: usuarioActual.id,
        nombreAlumno: usuarioActual.nombre_completo,
        areaCatedra: conversacion.area_interes || 'Cátedra Musical',
        calificacion: estrellas,
        comentario: comentarioResena,
      });

      setYaCalifico(true);
      setMostrarCalificar(false);
      setExitoResena(
        '✓ ¡Gracias! Tu calificación y comentario ya quedaron visibles en el perfil del profesor.'
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo guardar tu calificación en este momento.';
      setErrorResena(msg);
    } finally {
      setEnviandoResena(false);
    }
  };

  const renderMensaje = ({ item }: { item: MensajeRow }) => {
    const esMio = item.remitente_id === usuarioActual.id;

    return (
      <View
        style={[
          styles.bubbleWrapper,
          esMio ? styles.bubbleWrapperRight : styles.bubbleWrapperLeft,
        ]}
      >
        <View
          style={[
            styles.bubble,
            esMio ? styles.bubbleRight : styles.bubbleLeft,
          ]}
        >
          <Text
            style={[
              styles.bubbleAuthor,
              esMio ? styles.bubbleAuthorRight : styles.bubbleAuthorLeft,
            ]}
          >
            {esMio ? 'Tú' : item.nombre_remitente || nombreContraparte}
          </Text>
          <Text
            style={[
              styles.bubbleText,
              esMio ? styles.bubbleTextRight : styles.bubbleTextLeft,
            ]}
          >
            {item.contenido}
          </Text>
          <Text
            style={[
              styles.bubbleTime,
              esMio ? styles.bubbleTimeRight : styles.bubbleTimeLeft,
            ]}
          >
            {formatearHora(item.created_at)}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Cabecera de la Sala de Chat */}
      <View style={styles.chatHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <Text style={styles.backBtnText}>← Bandeja</Text>
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={styles.counterpartTitle} numberOfLines={1}>
            {nombreContraparte}
          </Text>
          <Text style={styles.areaSubtitle} numberOfLines={1}>
            🎼 {conversacion.area_interes || 'Cátedra Musical Fundaoboe'}
          </Text>
        </View>

        {/* Botón Post-Clase para Estudiantes Verificados */}
        {!esDocente && (
          <TouchableOpacity
            style={styles.rateClassBtn}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Calificar clase de 1 a 5 estrellas y dejar un comentario"
            onPress={() => {
              setErrorResena(null);
              setExitoResena(null);
              setMostrarCalificar((prev) => !prev);
            }}
          >
            <Text style={styles.rateClassBtnText}>
              {mostrarCalificar
                ? '✕ Cerrar'
                : yaCalifico
                ? '★ Editar Reseña'
                : '⭐ Calificar Clase'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {exitoResena && (
        <View
          style={styles.reviewSuccessBanner}
          accessible
          accessibilityRole="alert"
        >
          <Text style={styles.reviewSuccessText}>{exitoResena}</Text>
        </View>
      )}

      {/* Panel de Calificación Post-Clase (1 a 5 estrellas + comentario) */}
      {!esDocente && mostrarCalificar && (
        <ScrollView
          style={styles.reviewPanelScroll}
          contentContainerStyle={styles.reviewPanel}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.reviewPanelTitle}>
            ⭐ Finalizar y Calificar Clase con {nombreContraparte}
          </Text>
          <Text style={styles.reviewPanelSub}>
            Tu calificación (1 a 5 estrellas) y comentario quedarán visibles en el perfil público del profesor.
          </Text>

          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((valor) => {
              const activo = valor <= estrellas;
              return (
                <TouchableOpacity
                  key={valor}
                  style={[styles.starBtn, activo && styles.starBtnActive]}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Calificar con ${valor} ${
                    valor === 1 ? 'estrella' : 'estrellas'
                  }`}
                  onPress={() => setEstrellas(valor)}
                >
                  <Text
                    style={[
                      styles.starBtnText,
                      activo && styles.starBtnTextActive,
                    ]}
                  >
                    ★
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.starMeaningText}>
            {ETIQUETA_ESTRELLAS[estrellas]}
          </Text>

          <TextInput
            style={styles.reviewCommentInput}
            placeholder="Cuéntanos cómo fue tu clase (mínimo 5 caracteres)..."
            placeholderTextColor={THEME.borderSoft}
            value={comentarioResena}
            onChangeText={setComentarioResena}
            multiline
            maxLength={500}
            accessibilityLabel="Comentario sobre la clase"
          />

          {errorResena && (
            <View style={styles.reviewErrorBanner}>
              <Text style={styles.reviewErrorText}>⚠ {errorResena}</Text>
            </View>
          )}

          <TouchableOpacity
            disabled={enviandoResena}
            style={[
              styles.publishReviewBtn,
              enviandoResena && styles.publishReviewBtnDisabled,
            ]}
            activeOpacity={0.85}
            onPress={handlePublicarResena}
          >
            {enviandoResena ? (
              <ActivityIndicator size="small" color={THEME.navy} />
            ) : (
              <Text style={styles.publishReviewBtnText}>
                {yaCalifico
                  ? '✓ Actualizar Reseña en Perfil del Profesor'
                  : '★ Publicar Calificación y Comentario'}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* Lista de Mensajes con FlatList */}
      <View style={styles.messagesContainer}>
        {cargando ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="small" color={THEME.primary} />
            <Text style={styles.loadingText}>Cargando mensajes...</Text>
          </View>
        ) : (
          <FlatList
            data={mensajes}
            keyExtractor={(item) => item.id}
            renderItem={renderMensaje}
            contentContainerStyle={styles.flatListContent}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Text style={styles.emptyBoxText}>
                  Escribe el primer mensaje para coordinar tu clase de{' '}
                  {conversacion.area_interes || 'música'}.
                </Text>
              </View>
            }
          />
        )}
      </View>

      {/* Barra Inferior de Entrada de Mensaje */}
      <View style={styles.inputBar}>
        <TextInput
          style={styles.textInput}
          placeholder="Escribe un mensaje académico..."
          placeholderTextColor={THEME.borderSoft}
          value={textoInput}
          onChangeText={setTextoInput}
          multiline
        />
        <TouchableOpacity
          disabled={!textoInput.trim() || enviando}
          style={[
            styles.sendBtn,
            (!textoInput.trim() || enviando) && styles.sendBtnDisabled,
          ]}
          activeOpacity={0.85}
          onPress={handleEnviar}
        >
          <Text style={styles.sendBtnText}>
            {enviando ? '...' : 'Enviar →'}
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: {
    flex: 1,
    backgroundColor: THEME.background,
  },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.navy,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    gap: 10,
    flexWrap: 'wrap',
  },
  backBtn: {
    backgroundColor: THEME.primaryHover,
    borderWidth: 1,
    borderColor: THEME.gold,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  backBtnText: {
    color: THEME.gold,
    fontSize: 12,
    fontWeight: '900',
  },
  counterpartTitle: {
    color: THEME.surface,
    fontSize: 15.5,
    fontWeight: '900',
  },
  areaSubtitle: {
    color: THEME.gold,
    fontSize: 12,
    fontWeight: '800',
  },
  rateClassBtn: {
    backgroundColor: THEME.gold,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  rateClassBtnText: {
    color: THEME.navy,
    fontSize: 11.5,
    fontWeight: '900',
  },
  reviewSuccessBanner: {
    backgroundColor: THEME.successTint,
    borderWidth: 1.5,
    borderColor: THEME.success,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  reviewSuccessText: {
    color: THEME.successText,
    fontSize: 12,
    fontWeight: '800',
  },
  reviewPanelScroll: {
    maxHeight: 300,
    marginBottom: 10,
  },
  reviewPanel: {
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.primary,
    borderRadius: 14,
    padding: 14,
  },
  reviewPanelTitle: {
    color: THEME.textTitle,
    fontSize: 14,
    fontWeight: '900',
    marginBottom: 4,
  },
  reviewPanelSub: {
    color: THEME.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  starsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 6,
  },
  starBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: THEME.background,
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
    fontSize: 20,
    color: THEME.borderSoft,
  },
  starBtnTextActive: {
    color: THEME.gold,
  },
  starMeaningText: {
    color: THEME.primary,
    fontSize: 12,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 10,
  },
  reviewCommentInput: {
    backgroundColor: THEME.background,
    borderWidth: 1.5,
    borderColor: THEME.borderUi,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: THEME.textTitle,
    fontSize: 13,
    minHeight: 70,
    textAlignVertical: 'top',
    marginBottom: 10,
  },
  reviewErrorBanner: {
    backgroundColor: THEME.dangerTint,
    borderWidth: 1,
    borderColor: THEME.danger,
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  reviewErrorText: {
    color: THEME.dangerText,
    fontSize: 12,
    fontWeight: '800',
  },
  publishReviewBtn: {
    backgroundColor: THEME.gold,
    borderWidth: 1.5,
    borderColor: THEME.navy,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  publishReviewBtnDisabled: {
    opacity: 0.55,
  },
  publishReviewBtnText: {
    color: THEME.navy,
    fontSize: 13,
    fontWeight: '900',
  },
  messagesContainer: {
    flex: 1,
    backgroundColor: THEME.surface,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: THEME.borderUi,
    padding: 14,
    minHeight: 240,
    marginBottom: 12,
  },
  flatListContent: {
    paddingVertical: 6,
    gap: 10,
  },
  loadingBox: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  loadingText: {
    color: THEME.textMuted,
    fontSize: 12.5,
    marginTop: 8,
  },
  emptyBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  emptyBoxText: {
    color: THEME.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  bubbleWrapper: {
    flexDirection: 'row',
    marginVertical: 4,
  },
  bubbleWrapperRight: {
    justifyContent: 'flex-end',
  },
  bubbleWrapperLeft: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleRight: {
    backgroundColor: THEME.primary,
    borderBottomRightRadius: 4,
  },
  bubbleLeft: {
    backgroundColor: THEME.surfaceSub,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    borderBottomLeftRadius: 4,
  },
  bubbleAuthor: {
    fontSize: 10.5,
    fontWeight: '900',
    marginBottom: 3,
  },
  bubbleAuthorRight: {
    color: THEME.gold,
  },
  bubbleAuthorLeft: {
    color: THEME.primary,
  },
  bubbleText: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  bubbleTextRight: {
    color: THEME.surface,
    fontWeight: '600',
  },
  bubbleTextLeft: {
    color: THEME.textTitle,
    fontWeight: '600',
  },
  bubbleTime: {
    fontSize: 10,
    marginTop: 4,
    textAlign: 'right',
  },
  bubbleTimeRight: {
    color: THEME.surfaceSub,
  },
  bubbleTimeLeft: {
    color: THEME.textMuted,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.borderUi,
    borderRadius: 14,
    padding: 8,
    gap: 8,
  },
  textInput: {
    flex: 1,
    backgroundColor: THEME.background,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: THEME.textTitle,
    fontSize: 13.5,
    maxHeight: 90,
  },
  sendBtn: {
    backgroundColor: THEME.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: THEME.borderSoft,
  },
  sendBtnText: {
    color: THEME.surface,
    fontSize: 13,
    fontWeight: '900',
  },
});
