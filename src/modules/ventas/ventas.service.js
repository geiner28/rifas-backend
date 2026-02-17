const { query } = require('../../db/pool');
const { beginTransaction } = require('../../db/tx');
const SQL_QUERIES = require('./ventas.sql');
const logger = require('../../utils/logger');

class VentaService {
  async createVenta(ventaData) {
    const tx = await beginTransaction();
    
    try {
      const {
        rifa_id,
        cliente,
        boletas,
        metodo_pago,
        total_venta,
        total_pagado,
        notas,
        vendida_por
      } = ventaData;

      // 1. Buscar cliente existente por teléfono o identificación, si no existe crearlo
      let clienteId;
      
      // Primero buscar por teléfono
      let clienteResult = await tx.query(
        'SELECT id FROM clientes WHERE telefono = $1 LIMIT 1',
        [cliente.telefono]
      );
      
      // Si no encuentra por teléfono, buscar por identificación
      if (clienteResult.rows.length === 0 && cliente.identificacion) {
        clienteResult = await tx.query(
          'SELECT id FROM clientes WHERE identificacion = $1 LIMIT 1',
          [cliente.identificacion]
        );
      }
      
      if (clienteResult.rows.length > 0) {
        // Cliente existente encontrado
        clienteId = clienteResult.rows[0].id;
        logger.info(`Cliente existente encontrado: ${clienteId}`);
      } else {
        // Crear nuevo cliente
        const newClienteResult = await tx.query(
          'INSERT INTO clientes (nombre, telefono, email, direccion, identificacion) VALUES ($1, $2, $3, $4, $5) RETURNING id',
          [cliente.nombre, cliente.telefono, cliente.email || null, cliente.direccion || null, cliente.identificacion || null]
        );
        clienteId = newClienteResult.rows[0].id;
        logger.info(`Nuevo cliente creado: ${clienteId}`);
      }

      // 2. Calcular saldo pendiente
      const saldo_pendiente = total_venta - total_pagado;
      const estado_venta = saldo_pendiente <= 0 ? 'COMPLETADA' : 'PENDIENTE';

      // 3. Crear venta con campos mínimos
      const ventaResult = await tx.query(
        `INSERT INTO ventas (
          rifa_id, 
          cliente_id, 
          monto_total, 
          created_at
        ) VALUES ($1, $2, $3, CURRENT_TIMESTAMP) RETURNING *`,
        [
          rifa_id,
          clienteId,
          total_venta
        ]
      );

      const venta = ventaResult.rows[0];

      // 4. Validar y procesar cada boleta
      for (const boletaInfo of boletas) {
        const { id, reserva_token } = boletaInfo;

        // Verificar que la boleta existe y está bloqueada
        const boletaCheck = await tx.query(
          `SELECT id, estado, reserva_token, bloqueo_hasta 
           FROM boletas 
           WHERE id = $1 AND reserva_token = $2 AND bloqueo_hasta > CURRENT_TIMESTAMP`,
          [id, reserva_token]
        );

        if (boletaCheck.rows.length === 0) {
          throw new Error(`Boleta ${id} no está bloqueada o el token es inválido`);
        }

        // Actualizar estado de la boleta a PAGADA
        await tx.query(
          `UPDATE boletas 
           SET estado = 'PAGADA', 
               cliente_id = $1, 
               vendido_por = $2, 
               venta_id = $3, 
               reserva_token = NULL, 
               bloqueo_hasta = NULL, 
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $4`,
          [clienteId, vendida_por, venta.id, id]
        );
      }

      // 5. Si hay abono parcial, crear el primer abono (si la tabla abonos existe)
      if (total_pagado > 0 && saldo_pendiente > 0) {
        try {
          await tx.query(
            `INSERT INTO abonos (
              venta_id, 
              monto, 
              metodo_pago, 
              notas, 
              creado_por, 
              fecha_creacion
            ) VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)`,
            [
              venta.id,
              total_pagado,
              metodo_pago,
              'Abono inicial - ' + (notas || ''),
              vendida_por
            ]
          );
        } catch (error) {
          logger.warn('Table abonos might not exist, skipping abono creation');
        }
      }

      await tx.commit();
      
      logger.info(`Venta created: ${venta.id} with ${boletas.length} boletas`);
      
      return {
        ...venta,
        cliente_nombre: cliente.nombre,
        cliente_telefono: cliente.telefono,
        cliente_email: cliente.email,
        cliente_direccion: cliente.direccion,
        cliente_identificacion: cliente.identificacion,
        total_venta: total_venta,
        total_pagado: total_pagado,
        saldo_pendiente: saldo_pendiente,
        metodo_pago: metodo_pago,
        notas: notas,
        boletas_vendidas: boletas.length,
        cliente_info: {
          ...cliente,
          identificacion: cliente.identificacion
        }
      };
    } catch (error) {
      await tx.rollback();
      logger.error('Error creating venta:', error);
      throw error;
    }
  }

  async getAllVentas() {
    try {
      const result = await query(SQL_QUERIES.GET_ALL_VENTAS);
      return result.rows;
    } catch (error) {
      logger.error('Error getting ventas:', error);
      throw error;
    }
  }

  async getVentasByRifa(rifa_id) {
    try {
      const result = await query(SQL_QUERIES.GET_VENTAS_BY_RIFA, [rifa_id]);
      return result.rows;
    } catch (error) {
      logger.error('Error getting ventas by rifa:', error);
      throw error;
    }
  }

  async getVentasByVendedor(vendedor_id) {
    try {
      const result = await query(SQL_QUERIES.GET_VENTAS_BY_VENDEDOR, [vendedor_id]);
      return result.rows;
    } catch (error) {
      logger.error('Error getting ventas by vendedor:', error);
      throw error;
    }
  }

  async getVentaById(id) {
    try {
      const result = await query(SQL_QUERIES.GET_VENTA_BY_ID, [id]);
      if (result.rows.length === 0) {
        throw new Error('Venta not found');
      }
      return result.rows[0];
    } catch (error) {
      logger.error(`Error getting venta ${id}:`, error);
      throw error;
    }
  }

  async updateVenta(id, ventaData, actualizada_por) {
    try {
      const {
        cliente_nombre,
        cliente_telefono,
        total_boletas,
        monto_total,
        estado
      } = ventaData;

      const result = await query(SQL_QUERIES.UPDATE_VENTA, [
        cliente_nombre,
        cliente_telefono,
        total_boletas,
        monto_total,
        estado,
        actualizada_por,
        id
      ]);

      if (result.rows.length === 0) {
        throw new Error('Venta not found');
      }

      logger.info(`Venta updated: ${id}`);
      return result.rows[0];
    } catch (error) {
      logger.error(`Error updating venta ${id}:`, error);
      throw error;
    }
  }

  async updateVentaStatus(id, estado, actualizada_por) {
    try {
      const result = await query(SQL_QUERIES.UPDATE_VENTA_STATUS, [
        estado,
        actualizada_por,
        id
      ]);

      if (result.rows.length === 0) {
        throw new Error('Venta not found');
      }

      logger.info(`Venta status updated: ${id} to ${estado}`);
      return result.rows[0];
    } catch (error) {
      logger.error(`Error updating venta status ${id}:`, error);
      throw error;
    }
  }

  async deleteVenta(id) {
    try {
      const result = await query(SQL_QUERIES.DELETE_VENTA, [id]);
      if (result.rows.length === 0) {
        throw new Error('Venta not found');
      }
      logger.info(`Venta deleted: ${id}`);
      return result.rows[0];
    } catch (error) {
      logger.error(`Error deleting venta ${id}:`, error);
      throw error;
    }
  }

  async getVentasStats(rifa_id) {
    try {
      const result = await query(SQL_QUERIES.GET_VENTAS_STATS, [rifa_id]);
      return result.rows[0];
    } catch (error) {
      logger.error(`Error getting ventas stats for rifa ${rifa_id}:`, error);
      throw error;
    }
  }

  async getVentasStatsByVendedor(vendedor_id) {
    try {
      const result = await query(SQL_QUERIES.GET_VENTAS_STATS_BY_VENDEDOR, [vendedor_id]);
      return result.rows[0];
    } catch (error) {
      logger.error(`Error getting ventas stats for vendedor ${vendedor_id}:`, error);
      throw error;
    }
  }

  async getVentasByDateRange(fecha_inicio, fecha_fin) {
    try {
      const result = await query(SQL_QUERIES.GET_VENTAS_BY_DATE_RANGE, [fecha_inicio, fecha_fin]);
      return result.rows;
    } catch (error) {
      logger.error('Error getting ventas by date range:', error);
      throw error;
    }
  }

  async completeVenta(id, actualizada_por) {
    const tx = await beginTransaction();
    
    try {
      const ventaResult = await tx.query(
        'SELECT * FROM ventas WHERE id = $1 FOR UPDATE',
        [id]
      );

      if (ventaResult.rows.length === 0) {
        await tx.rollback();
        throw new Error('Venta not found');
      }

      const venta = ventaResult.rows[0];
      if (venta.estado !== 'pendiente') {
        await tx.rollback();
        throw new Error('Venta cannot be completed');
      }

      const updateResult = await tx.query(
        `UPDATE ventas 
         SET estado = 'completada', actualizada_por = $1, fecha_actualizacion = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *`,
        [actualizada_por, id]
      );

      await tx.commit();
      logger.info(`Venta completed: ${id}`);
      return updateResult.rows[0];
    } catch (error) {
      await tx.rollback();
      logger.error(`Error completing venta ${id}:`, error);
      throw error;
    }
  }

  async cancelVenta(id, motivo, actualizada_por) {
    const tx = await beginTransaction();
    
    try {
      const ventaResult = await tx.query(
        'SELECT * FROM ventas WHERE id = $1 FOR UPDATE',
        [id]
      );

      if (ventaResult.rows.length === 0) {
        await tx.rollback();
        throw new Error('Venta not found');
      }

      const venta = ventaResult.rows[0];
      if (venta.estado === 'completada') {
        await tx.rollback();
        throw new Error('Completed venta cannot be cancelled');
      }

      const updateResult = await tx.query(
        `UPDATE ventas 
         SET estado = 'cancelada', motivo_cancelacion = $1, actualizada_por = $2, fecha_actualizacion = CURRENT_TIMESTAMP
         WHERE id = $3
         RETURNING *`,
        [motivo, actualizada_por, id]
      );

      await tx.commit();
      logger.info(`Venta cancelled: ${id}`);
      return updateResult.rows[0];
    } catch (error) {
      await tx.rollback();
      logger.error(`Error cancelling venta ${id}:`, error);
      throw error;
    }
  }
}

module.exports = new VentaService();
