import { CRAAPScore, Source } from "./types"

export function computeLabel(score: CRAAPScore): "Sterk" | "Voldoende" | "Zwak" {
  score.total =
    score.currency + score.relevance + score.authority + score.accuracy + score.purpose
  if (score.total >= 20) {
    score.label = "Sterk"
  } else if (score.total >= 13) {
    score.label = "Voldoende"
  } else {
    score.label = "Zwak"
  }
  return score.label
}

export function sortByScore(sources: Source[]): Source[] {
  return [...sources].sort((a, b) => b.craap.total - a.craap.total)
}
