import './quiz.css'
import { dismissOnOutsideClick } from '../../dialog'
import { choiceQuestions, emojiQuestions } from './quiz-questions'

type Question = (typeof choiceQuestions)[number] | (typeof emojiQuestions)[number]

function shuffled<T>(items: readonly T[]) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const item = result[i]
    result[i] = result[j]
    result[j] = item
  }
  return result
}

export function connectQuiz(entry: HTMLButtonElement) {
  const dialog = document.querySelector<HTMLDialogElement>('#museum-quiz')!
  dismissOnOutsideClick(dialog)
  const progress = dialog.querySelector<HTMLParagraphElement>('#quiz-progress')!
  const prompt = dialog.querySelector<HTMLHeadingElement>('#quiz-prompt')!
  const options = dialog.querySelector<HTMLDivElement>('#quiz-options')!
  const answer = dialog.querySelector<HTMLParagraphElement>('#quiz-answer')!
  const actions = dialog.querySelector<HTMLDivElement>('#quiz-actions')!
  const reveal = dialog.querySelector<HTMLButtonElement>('#quiz-reveal')!
  const next = dialog.querySelector<HTMLButtonElement>('#quiz-next')!
  const feedback = dialog.querySelector<HTMLParagraphElement>('#quiz-feedback')!
  const sparks = dialog.querySelector<HTMLDivElement>('#quiz-sparks')!
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let round: Question[] = []
  let index = 0
  let advanceTimer: number | undefined

  function celebrate(control: HTMLButtonElement) {
    if (motion.matches) return
    const origin = control.getBoundingClientRect()
    const bounds = sparks.getBoundingClientRect()
    const x = origin.left + origin.width / 2 - bounds.left
    const y = origin.top + origin.height / 2 - bounds.top
    for (let i = 0; i < 22; i++) {
      const spark = document.createElement('i')
      const angle = i / 22 * Math.PI * 2 + (Math.random() - 0.5) * 0.4
      const reach = 45 + Math.random() * 120
      spark.style.left = x + 'px'
      spark.style.top = y + 'px'
      sparks.append(spark)
      const animation = spark.animate([
        { transform: 'scale(.4)', opacity: 0 },
        { opacity: 1, offset: 0.14 },
        {
          transform: `translate(${Math.cos(angle) * reach}px, ${Math.sin(angle) * reach}px) rotate(${110 + i * 21}deg)`,
          opacity: 0,
        },
      ], { duration: 680 + Math.random() * 170, easing: 'cubic-bezier(.14,.64,.3,1)' })
      animation.onfinish = () => spark.remove()
    }
  }

  function render() {
    const question = round.at(index)
    const guessing = !!question && 'emoji' in question
    progress.hidden = !question
    progress.textContent = `${String(index + 1).padStart(2, '0')} / ${round.length}`
    prompt.classList.toggle('quiz-emoji', guessing)
    options.replaceChildren()
    options.hidden = !question || guessing
    answer.textContent = ''
    answer.hidden = !guessing
    feedback.textContent = ''
    actions.hidden = !!question && !guessing
    reveal.hidden = !guessing
    next.textContent = question ? '下一题' : '再玩一次'

    if (!question) {
      prompt.textContent = '答题完成'
    } else if ('emoji' in question) {
      prompt.replaceChildren(...question.emoji.map((symbol) => {
        const slot = document.createElement('span')
        slot.textContent = symbol
        return slot
      }))
    } else {
      prompt.textContent = question.prompt
      for (const option of shuffled([question.answer, ...question.alternatives])) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'quiz-button quiz-option'
        button.textContent = option
        button.onclick = () => {
          if (advanceTimer !== undefined) return
          if (option !== question.answer) {
            button.dataset.result = 'wrong'
            feedback.textContent = '答错了'
            return
          }
          button.dataset.result = 'correct'
          feedback.textContent = '答对了'
          celebrate(button)
          advanceTimer = window.setTimeout(() => {
            advanceTimer = undefined
            index++
            render()
          }, motion.matches ? 320 : 760)
        }
        options.append(button)
      }
    }
    dialog.scrollTop = 0
    if (dialog.open) prompt.focus({ preventScroll: true })
  }

  function start() {
    round = [...shuffled(choiceQuestions).slice(0, 5), ...shuffled(emojiQuestions).slice(0, 5)]
    index = 0
    render()
  }

  entry.addEventListener('click', () => {
    start()
    dialog.showModal()
  })
  reveal.addEventListener('click', () => {
    answer.textContent = round[index].answer
  })
  next.addEventListener('click', () => {
    if (index === round.length) {
      start()
      return
    }
    celebrate(next)
    index++
    render()
  })
  dialog.addEventListener('close', () => {
    clearTimeout(advanceTimer)
    advanceTimer = undefined
    sparks.replaceChildren()
  })
}
