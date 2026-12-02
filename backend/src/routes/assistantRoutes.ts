import { Router } from 'express'
import { rateLimit } from '../middleware/rateLimit'
import { answerCustomerQuery } from '../services/ragService'

export function createAssistantRouter() {
  const router = Router()

  /**
   * POST /api/assistant/chat
   * RAG-augmented LLM chat for customer support.
   */
  // Public help assistant: no sign-in, but capped per caller because each call may reach a paid model.
  router.post('/chat', rateLimit({ name: 'assistant', windowMs: 60_000, max: 12 }), async (req, res) => {
    try {
      const { message, history } = req.body

      if (!message || typeof message !== 'string') {
        return res.status(400).json({ error: 'Message text is required.' })
      }

      const result = await answerCustomerQuery({
        query: message.trim().slice(0, 2000),
        history: Array.isArray(history) ? history : [],
      })

      res.json(result)
    } catch (error) {
      console.error('[assistantRoutes] Chat error:', error)
      const errMessage = error instanceof Error ? error.message : String(error)
      res.status(500).json({ error: errMessage })
    }
  })

  return router
}
