const express = require('express');
const router = express.Router();
const ventaController = require('./ventas.controller');
const { authenticateToken, authorize } = require('../../middlewares/auth');
const { validate, validateParams, validateQuery } = require('../../middlewares/validate');
const Joi = require('joi');

const createVentaSchema = Joi.object({
  rifa_id: Joi.string().uuid().required(),
  cliente: Joi.object({
    nombre: Joi.string().required().max(200),
    telefono: Joi.string().required().max(20),
    email: Joi.string().email().optional().max(100),
    direccion: Joi.string().optional().max(300),
    identificacion: Joi.string().optional().max(20)
  }).required(),
  boletas: Joi.array().items(
    Joi.object({
      id: Joi.string().uuid().required(),
      reserva_token: Joi.string().required()
    })
  ).min(1).required(),
  metodo_pago: Joi.string().valid('EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'NEQUI', 'DAVIPLATA').required(),
  total_venta: Joi.number().positive().required(),
  total_pagado: Joi.number().positive().required(),
  notas: Joi.string().optional().max(500)
});

const updateVentaSchema = Joi.object({
  cliente_nombre: Joi.string().max(200),
  cliente_telefono: Joi.string().max(20),
  total_boletas: Joi.number().integer().positive(),
  monto_total: Joi.number().positive(),
  estado: Joi.string().valid('pendiente', 'completada', 'cancelada')
}).min(1);

const cancelVentaSchema = Joi.object({
  motivo: Joi.string().required().max(500)
});

const idSchema = Joi.object({
  id: Joi.number().integer().positive().required()
});

const rifaIdSchema = Joi.object({
  rifa_id: Joi.number().integer().positive().required()
});

const dateRangeQuerySchema = Joi.object({
  fecha_inicio: Joi.date().iso().required(),
  fecha_fin: Joi.date().iso().min(Joi.ref('fecha_inicio')).required()
});

router.post('/', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin', 'vendedor']), 
  validate(createVentaSchema), 
  ventaController.createVenta
);

router.get('/', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin']), 
  ventaController.getAllVentas
);

router.get('/my', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin', 'vendedor']), 
  ventaController.getMyVentas
);

router.get('/my/stats', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin', 'vendedor']), 
  ventaController.getMyStats
);

router.get('/date-range', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin']), 
  validateQuery(dateRangeQuerySchema), 
  ventaController.getVentasByDateRange
);

router.get('/rifa/:rifa_id', 
  authenticateToken, 
  validateParams(rifaIdSchema), 
  ventaController.getVentasByRifa
);

router.get('/rifa/:rifa_id/stats', 
  authenticateToken, 
  validateParams(rifaIdSchema), 
  ventaController.getVentasStats
);

router.get('/:id', 
  authenticateToken, 
  validateParams(idSchema), 
  ventaController.getVentaById
);

router.put('/:id', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin', 'vendedor']), 
  validateParams(idSchema),
  validate(updateVentaSchema), 
  ventaController.updateVenta
);

router.post('/:id/complete', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin', 'vendedor']), 
  validateParams(idSchema), 
  ventaController.completeVenta
);

router.post('/:id/cancel', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin', 'vendedor']), 
  validateParams(idSchema),
  validate(cancelVentaSchema), 
  ventaController.cancelVenta
);

router.delete('/:id', 
  authenticateToken, 
  authorize(['SUPER_ADMIN', 'admin']), 
  validateParams(idSchema), 
  ventaController.deleteVenta
);

module.exports = router;
