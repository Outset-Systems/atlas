class ConflictError(Exception):
    pass


class BusyError(Exception):
    pass


class RejectedError(Exception):

    def __init__(self, problems):
        self.problems = problems if isinstance(problems, list) else [str(problems)]
        super().__init__("; ".join(self.problems))
